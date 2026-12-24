import React, { useMemo, useState } from "react";
import {
  formatCurrency,
  formatNumber,
  getSaleNetRevenue,
  inRange,
  isAmountsMasked,
  isoDate,
  MASKED_AMOUNT_PLACEHOLDER,
} from "../../lib/format";
import type {
  ExpenseRecord,
  HcbType,
  LabourPayment,
  ProductionRecord,
  SaleRecord,
} from "../../types";

export interface ChartDataPoint {
  date: string;
  label: string;
  blocks: number;
  revenue: number;
  expenses: number;
}

interface DashboardChartsProps {
  data?: ChartDataPoint[];
  productions?: ProductionRecord[];
  sales?: SaleRecord[];
  expenses?: ExpenseRecord[];
  labourPayments?: LabourPayment[];
  hcbTypes?: HcbType[];
}

type TimeRange = "7d" | "30d" | "12w";
type DisplayMode = "charts" | "table";

function formatCompactMoney(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return `${sign}${Math.round(abs)}`;
}

function shortDayLabel(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso.slice(5);
  return d.toLocaleDateString("en-US", { weekday: "short" });
}

function shortMonthDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso.slice(5);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function DashboardCharts({
  data = [],
  productions = [],
  sales = [],
  expenses = [],
  labourPayments = [],
  hcbTypes = [],
}: DashboardChartsProps) {
  const [range, setRange] = useState<TimeRange>("7d");
  const [displayMode, setDisplayMode] = useState<DisplayMode>("charts");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const series = useMemo<ChartDataPoint[]>(() => {
    const hasRawData =
      productions.length > 0 || sales.length > 0 || expenses.length > 0 || labourPayments.length > 0;
    if (!hasRawData && data.length > 0 && range === "7d") {
      return data;
    }

    const today = new Date();
    today.setHours(12, 0, 0, 0);

    const calcRangeTotals = (startISO: string, endISO: string) => {
      const blocks = productions
        .filter((p) => p.date && inRange(p.date.split("T")[0], startISO, endISO))
        .reduce((sum, p) => sum + (Number(p.good_blocks) || 0), 0);

      const revenue = sales
        .filter((s) => s.date && inRange(s.date.split("T")[0], startISO, endISO))
        .reduce((sum, s) => sum + getSaleNetRevenue(s), 0);

      const opExpenses = expenses
        .filter((e) => e.date && inRange(e.date.split("T")[0], startISO, endISO))
        .reduce((sum, e) => sum + (Number(e.price) || 0), 0);

      const wageExpenses = labourPayments
        .filter((w) => w.date && inRange(w.date.split("T")[0], startISO, endISO))
        .reduce((sum, w) => sum + (Number(w.total_amount) || 0), 0);

      return { blocks, revenue, expenses: opExpenses + wageExpenses };
    };

    if (range === "7d") {
      if (data.length === 7 && !hasRawData) return data;
      const pts: ChartDataPoint[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const key = isoDate(d);
        const totals = calcRangeTotals(key, key);
        pts.push({
          date: key,
          label: shortDayLabel(key),
          blocks: totals.blocks,
          revenue: totals.revenue,
          expenses: totals.expenses,
        });
      }
      return pts;
    }

    if (range === "30d") {
      const pts: ChartDataPoint[] = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);
        const key = isoDate(d);
        const totals = calcRangeTotals(key, key);
        pts.push({
          date: key,
          label: shortMonthDay(key),
          blocks: totals.blocks,
          revenue: totals.revenue,
          expenses: totals.expenses,
        });
      }
      return pts;
    }

    // 12 weekly buckets
    const pts: ChartDataPoint[] = [];
    for (let w = 11; w >= 0; w--) {
      const end = new Date(today);
      end.setDate(today.getDate() - w * 7);
      const start = new Date(end);
      start.setDate(end.getDate() - 6);
      const startISO = isoDate(start);
      const endISO = isoDate(end);
      const totals = calcRangeTotals(startISO, endISO);
      pts.push({
        date: `${startISO} → ${endISO}`,
        label: shortMonthDay(startISO),
        blocks: totals.blocks,
        revenue: totals.revenue,
        expenses: totals.expenses,
      });
    }
    return pts;
  }, [data, productions, sales, expenses, labourPayments, range]);

  const mixBreakdown = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const daysBack = range === "7d" ? 6 : range === "30d" ? 29 : 83;
    const start = new Date(today);
    start.setDate(today.getDate() - daysBack);
    const startISO = isoDate(start);
    const endISO = isoDate(today);

    const byType = new Map<string, number>();
    productions.forEach((p) => {
      if (!p.date || !inRange(p.date.split("T")[0], startISO, endISO)) return;
      const qty = Number(p.good_blocks) || 0;
      if (qty <= 0) return;
      byType.set(p.hcb_type_id, (byType.get(p.hcb_type_id) || 0) + qty);
    });

    const total = Array.from(byType.values()).reduce((a, b) => a + b, 0);
    const rows = Array.from(byType.entries())
      .map(([typeId, blocks]) => {
        const meta = hcbTypes.find((h) => h.id === typeId);
        return {
          typeId,
          code: meta?.code || typeId,
          blocks,
          pct: total > 0 ? Math.round((blocks / total) * 100) : 0,
        };
      })
      .sort((a, b) => b.blocks - a.blocks)
      .slice(0, 5);

    return { total, rows };
  }, [productions, hcbTypes, range]);

  const totalBlocks = series.reduce((sum, d) => sum + (Number(d.blocks) || 0), 0);
  const totalRevenue = series.reduce((sum, d) => sum + (Number(d.revenue) || 0), 0);
  const totalExpenses = series.reduce((sum, d) => sum + (Number(d.expenses) || 0), 0);
  const netProfit = totalRevenue - totalExpenses;
  const profitMarginPct = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;
  const avgBlocks = series.length > 0 ? Math.round(totalBlocks / series.length) : 0;

  const maxBlocks = Math.max(10, ...series.map((d) => Number(d.blocks) || 0));
  const maxMoney = Math.max(
    1000,
    ...series.map((d) => Math.max(Number(d.revenue) || 0, Number(d.expenses) || 0))
  );

  const focusedPoint =
    activeIdx !== null && series[activeIdx] ? series[activeIdx] : series[series.length - 1];

  const periodLabel = range === "7d" ? "7 Days" : range === "30d" ? "30 Days" : "12 Weeks";
  const barColors = ["#0284c7", "#10b981", "#d97706", "#8b5cf6", "#64748b"];

  return (
    <section className="app-card p-4 sm:p-5 space-y-5" aria-label="Production and profit trends">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-900/10 dark:border-white/10 pb-3.5">
        <div>
          <h3 className="text-base font-bold tracking-tight text-slate-900">
            Production &amp; Profit Trends
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {periodLabel} · Good blocks output, sales revenue, operating expenses, and net profit
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="glass-segment inline-flex items-center gap-0.5"
            role="tablist"
            aria-label="Chart period"
          >
            {(
              [
                { id: "7d", label: "7 Days" },
                { id: "30d", label: "30 Days" },
                { id: "12w", label: "12 Weeks" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={range === opt.id}
                onClick={() => {
                  setRange(opt.id);
                  setActiveIdx(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[0.45rem] transition-all cursor-pointer whitespace-nowrap min-h-[34px] ${
                  range === opt.id
                    ? "glass-segment-active"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            className="glass-segment inline-flex items-center gap-0.5"
            role="tablist"
            aria-label="Display mode"
          >
            {(
              [
                { id: "charts", label: "Charts" },
                { id: "table", label: "Table" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={displayMode === m.id}
                onClick={() => setDisplayMode(m.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[0.45rem] transition-all cursor-pointer whitespace-nowrap min-h-[34px] ${
                  displayMode === m.id
                    ? "glass-segment-active"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="border-b sm:border-b-0 sm:border-r border-slate-900/10 pb-2 sm:pb-0 sm:pr-3">
          <p className="text-[11px] font-medium text-slate-500">Blocks Produced</p>
          <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
            {formatNumber(totalBlocks)}
          </p>
          <p className="text-[11px] text-slate-500 tabular-nums">
            Avg {formatNumber(avgBlocks)} / {range === "12w" ? "week" : "day"}
          </p>
        </div>
        <div className="border-b sm:border-b-0 lg:border-r border-slate-900/10 pb-2 sm:pb-0 lg:pr-3">
          <p className="text-[11px] font-medium text-slate-500">Sales Revenue</p>
          <p className="text-lg font-bold text-emerald-700 tabular-nums mt-0.5">
            {formatCurrency(totalRevenue)}
          </p>
          <p className="text-[11px] text-slate-500">{periodLabel} net invoiced</p>
        </div>
        <div className="sm:border-r border-slate-900/10 sm:pr-3">
          <p className="text-[11px] font-medium text-slate-500">Expenses &amp; Wages</p>
          <p className="text-lg font-bold text-rose-700 tabular-nums mt-0.5">
            {formatCurrency(totalExpenses)}
          </p>
          <p className="text-[11px] text-slate-500">Operating + labour payouts</p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-slate-500">Net Operating Profit</p>
          <p
            className={`text-lg font-bold tabular-nums mt-0.5 ${
              netProfit >= 0 ? "text-slate-900" : "text-rose-700"
            }`}
          >
            {formatCurrency(netProfit)}
          </p>
          <p
            className={`text-[11px] font-medium tabular-nums ${
              netProfit >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {totalRevenue > 0 ? `${profitMarginPct}% margin` : "No sales in period"}
          </p>
        </div>
      </div>

      {displayMode === "charts" ? (
        <div className="space-y-5">
          {/* Focused Bucket Readout */}
          {focusedPoint && (
            <div className="glass-inset flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3.5 py-2.5 text-xs">
              <span className="font-bold text-slate-900">
                {focusedPoint.label}{" "}
                <span className="font-normal text-slate-500 font-mono text-[11px]">
                  ({focusedPoint.date})
                </span>
              </span>
              <span className="text-slate-600 tabular-nums">
                Blocks: <strong className="text-slate-900">{formatNumber(focusedPoint.blocks)}</strong>
              </span>
              <span className="text-slate-600 tabular-nums">
                Revenue:{" "}
                <strong className="text-emerald-700">{formatCurrency(focusedPoint.revenue)}</strong>
              </span>
              <span className="text-slate-600 tabular-nums">
                Expenses:{" "}
                <strong className="text-rose-700">{formatCurrency(focusedPoint.expenses)}</strong>
              </span>
              <span className="text-slate-600 tabular-nums">
                Net:{" "}
                <strong
                  className={
                    focusedPoint.revenue - focusedPoint.expenses >= 0
                      ? "text-slate-900"
                      : "text-rose-700"
                  }
                >
                  {formatCurrency(focusedPoint.revenue - focusedPoint.expenses)}
                </strong>
              </span>
            </div>
          )}

          {/* Dual Charts Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* 1. Blocks Produced Bar Chart */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <h4 className="font-semibold text-slate-900">Blocks Produced</h4>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  Dashed line: avg {formatNumber(avgBlocks)}
                </span>
              </div>
              <ProductionBarSvg
                series={series}
                maxVal={maxBlocks}
                avgVal={avgBlocks}
                activeIdx={activeIdx}
                onSelect={setActiveIdx}
                compact={range === "30d"}
              />
            </div>

            {/* 2. Revenue vs Expenses & Net Profit Line Chart */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <h4 className="font-semibold text-slate-900">Revenue vs. Expenses &amp; Net Profit</h4>
                <div className="flex items-center gap-3 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />
                    Revenue
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                    Expenses
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-slate-900 dark:bg-sky-400 rounded" />
                    Profit
                  </span>
                </div>
              </div>
              <ProfitTrendSvg
                series={series}
                maxMoney={maxMoney}
                activeIdx={activeIdx}
                onSelect={setActiveIdx}
                compact={range === "30d"}
              />
            </div>
          </div>

          {/* 3. HCB Output Mix Breakdown */}
          {mixBreakdown.rows.length > 0 && (
            <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <h4 className="font-semibold text-slate-900">HCB Output Mix ({periodLabel})</h4>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {formatNumber(mixBreakdown.total)} total blocks
                </span>
              </div>
              <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-900/8 dark:bg-white/10 p-0.5 gap-0.5">
                {mixBreakdown.rows.map((item, idx) => (
                  <div
                    key={item.typeId}
                    title={`${item.code}: ${formatNumber(item.blocks)} (${item.pct}%)`}
                    style={{
                      width: `${Math.max(item.pct, 2)}%`,
                      backgroundColor: barColors[idx % barColors.length],
                    }}
                    className="h-full rounded-full"
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                {mixBreakdown.rows.map((item, idx) => (
                  <div key={item.typeId} className="inline-flex items-center gap-1.5 text-slate-700">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: barColors[idx % barColors.length] }}
                    />
                    <span className="font-semibold text-slate-900">{item.code}</span>
                    <span className="text-slate-500 tabular-nums">
                      {formatNumber(item.blocks)} ({item.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-900/10 rounded-xl bg-white/40">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-white/55 border-b border-slate-900/10 text-slate-600 text-[11px]">
                <th className="px-3.5 py-2.5 text-left font-semibold">Period</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Blocks Produced</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Revenue</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Expenses</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/6">
              {series.map((row) => {
                const net = (Number(row.revenue) || 0) - (Number(row.expenses) || 0);
                return (
                  <tr key={row.date} className="hover:bg-white/60 transition-colors">
                    <td className="px-3.5 py-2 font-semibold text-slate-900 whitespace-nowrap">
                      {row.label}{" "}
                      <span className="text-[11px] text-slate-500 font-normal font-mono">
                        ({row.date})
                      </span>
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono font-semibold text-slate-900">
                      {formatNumber(row.blocks)}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono font-semibold text-emerald-700">
                      {formatCurrency(row.revenue)}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono font-semibold text-rose-700">
                      {formatCurrency(row.expenses)}
                    </td>
                    <td
                      className={`px-3.5 py-2 text-right font-mono font-bold ${
                        net >= 0 ? "text-slate-900" : "text-rose-700"
                      }`}
                    >
                      {formatCurrency(net)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-900/12 bg-white/55 font-bold">
                <td className="px-3.5 py-2.5 text-slate-900">{periodLabel} Total</td>
                <td className="px-3.5 py-2.5 text-right font-mono text-slate-900">
                  {formatNumber(totalBlocks)}
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono text-emerald-700">
                  {formatCurrency(totalRevenue)}
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono text-rose-700">
                  {formatCurrency(totalExpenses)}
                </td>
                <td
                  className={`px-3.5 py-2.5 text-right font-mono ${
                    netProfit >= 0 ? "text-slate-900" : "text-rose-700"
                  }`}
                >
                  {formatCurrency(netProfit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

interface ProductionBarSvgProps {
  series: ChartDataPoint[];
  maxVal: number;
  avgVal: number;
  activeIdx: number | null;
  onSelect: (idx: number | null) => void;
  compact: boolean;
}

function ProductionBarSvg({
  series,
  maxVal,
  avgVal,
  activeIdx,
  onSelect,
  compact,
}: ProductionBarSvgProps) {
  const w = 560;
  const h = 210;
  const padL = 44;
  const padR = 12;
  const padT = 14;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const step = innerW / Math.max(1, series.length);
  const barW = Math.max(4, Math.min(34, step * 0.62));
  const avgY = padT + innerH - (Math.min(avgVal, maxVal) / maxVal) * innerH;
  const ticks = [0, 0.5, 1];
  const labelEvery = compact ? 5 : series.length > 10 ? 2 : 1;

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full min-w-[300px] h-[210px] select-none"
        role="img"
        aria-label="Bar chart of blocks produced"
        onMouseLeave={() => onSelect(null)}
      >
        <defs>
          <linearGradient id="appProdBar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1e293b" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#475569" stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id="appProdBarActive" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="1" />
            <stop offset="100%" stopColor="#d97706" stopOpacity="0.82" />
          </linearGradient>
        </defs>
        {ticks.map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                className="stroke-slate-900/10 dark:stroke-white/15"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                className="fill-slate-500 dark:fill-slate-400"
                fontFamily="IBM Plex Mono, monospace"
              >
                {formatCompactMoney(Math.round(maxVal * t))}
              </text>
            </g>
          );
        })}

        {avgVal > 0 && (
          <line
            x1={padL}
            y1={avgY}
            x2={w - padR}
            y2={avgY}
            stroke="#f59e0b"
            strokeWidth="1.25"
            strokeDasharray="4 3"
          />
        )}

        {series.map((pt, i) => {
          const val = Number(pt.blocks) || 0;
          const barH = Math.max(val > 0 ? 3 : 0, (val / maxVal) * innerH);
          const x = padL + i * step + (step - barW) / 2;
          const y = padT + innerH - barH;
          const isActive = activeIdx === i;
          return (
            <g
              key={pt.date}
              className="cursor-pointer"
              onMouseEnter={() => onSelect(i)}
              onClick={() => onSelect(isActive ? null : i)}
            >
              <rect
                x={padL + i * step}
                y={padT}
                width={step}
                height={innerH + padB}
                rx={6}
                className={isActive ? "fill-white/45 dark:fill-white/12" : "fill-transparent"}
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={Math.min(5, barW / 2)}
                className={isActive ? "fill-amber-500" : "fill-slate-800 dark:fill-sky-400"}
                opacity={activeIdx === null || isActive ? 0.92 : 0.45}
              />
              {i % labelEvery === 0 && (
                <text
                  x={padL + i * step + step / 2}
                  y={h - 10}
                  textAnchor="middle"
                  fontSize="10"
                  className={
                    isActive
                      ? "fill-slate-900 dark:fill-white"
                      : "fill-slate-500 dark:fill-slate-400"
                  }
                  fontWeight={isActive ? "700" : "500"}
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

interface ProfitTrendSvgProps {
  series: ChartDataPoint[];
  maxMoney: number;
  activeIdx: number | null;
  onSelect: (idx: number | null) => void;
  compact: boolean;
}

function ProfitTrendSvg({
  series,
  maxMoney,
  activeIdx,
  onSelect,
  compact,
}: ProfitTrendSvgProps) {
  const w = 560;
  const h = 210;
  const padL = 48;
  const padR = 12;
  const padT = 14;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const step = innerW / Math.max(1, series.length);
  const subBarW = Math.max(2, Math.min(14, step * 0.3));
  const ticks = [0, 0.5, 1];
  const labelEvery = compact ? 5 : series.length > 10 ? 2 : 1;

  // Map net profit within [0, maxMoney] clamped cleanly so line stays readable inside chart
  const netPoints = series.map((pt, i) => {
    const net = (Number(pt.revenue) || 0) - (Number(pt.expenses) || 0);
    const clamped = Math.max(0, Math.min(maxMoney, net));
    const cx = padL + i * step + step / 2;
    const cy = padT + innerH - (clamped / maxMoney) * innerH;
    return { cx, cy, net };
  });

  const polylinePath = netPoints.map((p) => `${p.cx},${p.cy}`).join(" ");
  const baselineY = padT + innerH;
  const areaPath =
    netPoints.length > 1
      ? `M ${netPoints[0].cx},${baselineY} ` +
        netPoints.map((p) => `L ${p.cx},${p.cy}`).join(" ") +
        ` L ${netPoints[netPoints.length - 1].cx},${baselineY} Z`
      : "";

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full min-w-[300px] h-[210px] select-none"
        role="img"
        aria-label="Chart of revenue, expenses, and net profit"
        onMouseLeave={() => onSelect(null)}
      >
        <defs>
          <linearGradient id="appRevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#047857" stopOpacity="0.68" />
          </linearGradient>
          <linearGradient id="appExpGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#be123c" stopOpacity="0.64" />
          </linearGradient>
          <linearGradient id="appProfitArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f172a" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                className="stroke-slate-900/10 dark:stroke-white/15"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                className="fill-slate-500 dark:fill-slate-400"
                fontFamily="IBM Plex Mono, monospace"
              >
                {isAmountsMasked() ? MASKED_AMOUNT_PLACEHOLDER : formatCompactMoney(maxMoney * t)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} className="fill-slate-900/10 dark:fill-sky-400/15" />}

        {series.map((pt, i) => {
          const rev = Number(pt.revenue) || 0;
          const exp = Number(pt.expenses) || 0;
          const revH = Math.max(rev > 0 ? 2 : 0, (rev / maxMoney) * innerH);
          const expH = Math.max(exp > 0 ? 2 : 0, (exp / maxMoney) * innerH);
          const centerX = padL + i * step + step / 2;
          const isActive = activeIdx === i;

          return (
            <g
              key={pt.date}
              className="cursor-pointer"
              onMouseEnter={() => onSelect(i)}
              onClick={() => onSelect(isActive ? null : i)}
            >
              <rect
                x={padL + i * step}
                y={padT}
                width={step}
                height={innerH + padB}
                rx={6}
                className={isActive ? "fill-white/45 dark:fill-white/12" : "fill-transparent"}
              />
              <rect
                x={centerX - subBarW - 1}
                y={padT + innerH - revH}
                width={subBarW}
                height={revH}
                rx={2.5}
                fill="url(#appRevGrad)"
                opacity={activeIdx === null || isActive ? 0.92 : 0.35}
              />
              <rect
                x={centerX + 1}
                y={padT + innerH - expH}
                width={subBarW}
                height={expH}
                rx={2.5}
                fill="url(#appExpGrad)"
                opacity={activeIdx === null || isActive ? 0.9 : 0.35}
              />
              {i % labelEvery === 0 && (
                <text
                  x={centerX}
                  y={h - 10}
                  textAnchor="middle"
                  fontSize="10"
                  className={
                    isActive
                      ? "fill-slate-900 dark:fill-white"
                      : "fill-slate-500 dark:fill-slate-400"
                  }
                  fontWeight={isActive ? "700" : "500"}
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}

        {netPoints.length > 1 && (
          <polyline
            fill="none"
            className="stroke-slate-900 dark:stroke-sky-400"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePath}
          />
        )}

        {netPoints.map((p, i) => (
          <circle
            key={series[i].date}
            cx={p.cx}
            cy={p.cy}
            r={activeIdx === i ? 4.5 : compact ? 2 : 3}
            className={
              p.net >= 0
                ? "fill-slate-900 dark:fill-sky-400 stroke-white dark:stroke-slate-900"
                : "fill-rose-600 dark:fill-rose-400 stroke-white dark:stroke-slate-900"
            }
            strokeWidth="1.5"
          />
        ))}
      </svg>
    </div>
  );
}
