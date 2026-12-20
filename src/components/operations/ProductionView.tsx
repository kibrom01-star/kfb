import React, { useState, useMemo } from "react";
import { useData } from "../../context/DataContext";
import type { ProductionRecord } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { Pagination } from "../common/Pagination";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { formatNumber, formatDateWithDay, getSundayToSaturdayWeek, todayISO } from "../../lib/format";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
} from "../../lib/draftStorage";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";
import { ProductionFormModal, type ProductionFormState } from "./ProductionFormModal";

export function ProductionView() {
  const {
    productions,
    createProduction,
    deleteProduction,
    deleteProductionsBulk,
    machines,
    hcbTypes,
  } = useData();

  const initialDraft = useMemo(() => loadDraft<any>("production_form"), []);
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialDraft?.isOpen));
  const [editingRecord, setEditingRecord] = useState<ProductionRecord | null>(
    () => initialDraft?.data?.editingRecord ?? null
  );
  const [initialModalFormData, setInitialModalFormData] = useState<ProductionFormState | null>(
    () => (initialDraft?.isOpen ? initialDraft?.data?.formData ?? null : null)
  );
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialDraft?.isOpen));
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filterMachine, setFilterMachine] = useState<string>("all");
  const [filterHcb, setFilterHcb] = useState<string>("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  const [quickBrokenOpen, setQuickBrokenOpen] = useState(false);
  const [quickBrokenData, setQuickBrokenData] = useState({
    date: todayISO(),
    machine_id: "",
    hcb_type_id: "",
    broken_blocks: "" as unknown as number,
    notes: "Broken HCB recording",
  });
  const [quickBrokenError, setQuickBrokenError] = useState<string | null>(null);

  const handleOpenQuickBroken = () => {
    setQuickBrokenData({
      date: todayISO(),
      machine_id: machines[0]?.id || "",
      hcb_type_id: hcbTypes[0]?.id || "",
      broken_blocks: "" as unknown as number,
      notes: "Broken HCB recording",
    });
    setQuickBrokenError(null);
    setQuickBrokenOpen(true);
  };

  const handleSaveQuickBroken = (e: React.FormEvent) => {
    e.preventDefault();
    setQuickBrokenError(null);
    if (!quickBrokenData.machine_id) {
      setQuickBrokenError("Please select a Machine.");
      return;
    }
    if (!quickBrokenData.hcb_type_id) {
      setQuickBrokenError("Please select an HCB Type.");
      return;
    }
    const brokenQty = Number(quickBrokenData.broken_blocks);
    if (!brokenQty || brokenQty <= 0) {
      setQuickBrokenError("Please enter valid broken blocks quantity.");
      return;
    }

    const ok = createProduction({
      date: quickBrokenData.date,
      machine_id: quickBrokenData.machine_id,
      hcb_type_id: quickBrokenData.hcb_type_id,
      cement_bags_used: 0,
      panels_per_cement_bag: 0,
      blocks_per_panel: 4,
      broken_blocks: brokenQty,
      notes: quickBrokenData.notes,
    });
    if (ok) {
      setQuickBrokenOpen(false);
    }
  };

  React.useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("production_form");
        if (d?.isOpen && d.data?.formData) {
          setEditingRecord(d.data.editingRecord ?? null);
          setInitialModalFormData(d.data.formData);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [modalOpen]);

  const closeProductionModal = () => {
    setModalOpen(false);
    setEditingRecord(null);
    setInitialModalFormData(null);
    setDraftRecovered(false);
  };

  const handleOpenAdd = () => {
    setEditingRecord(null);
    setInitialModalFormData(null);
    setDraftRecovered(false);
    setModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  const handleOpenEdit = (rec: ProductionRecord) => {
    setEditingRecord(rec);
    setInitialModalFormData(null);
    setDraftRecovered(false);
    setModalOpen(true);
  };

  // Filter, search & sort newest first so weeks stay grouped cleanly
  const filtered = useMemo(() => {
    return productions
      .filter((p) => {
        const m = machines.find((mac) => mac.id === p.machine_id);
        const t = hcbTypes.find((typ) => typ.id === p.hcb_type_id);

        if (filterMachine !== "all" && p.machine_id !== filterMachine) return false;
        if (filterHcb !== "all" && p.hcb_type_id !== filterHcb) return false;

        if (search.trim()) {
          const query = search.toLowerCase();
          const matchesDate = p.date.includes(query);
          const matchesCode = (t?.code || "").toLowerCase().includes(query);
          const matchesMachine = (m?.name || "").toLowerCase().includes(query);
          if (!matchesDate && !matchesCode && !matchesMachine) return false;
        }
        return true;
      })
      .sort((a, b) => compareByDate(a.date, b.date, dateSortOrder, a.created_at, b.created_at));
  }, [productions, filterMachine, filterHcb, search, machines, hcbTypes, dateSortOrder]);

  // Weekly totals map keyed by Sunday ISO date
  const weeklyStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { weekLabel: string; runs: number; cement: number; broken: number; goodBlocks: number }
    >();
    filtered.forEach((p) => {
      const week = getSundayToSaturdayWeek(p.date);
      const existing = map.get(week.sundayISO);
      if (existing) {
        existing.runs += 1;
        existing.cement += Number(p.cement_bags_used) || 0;
        existing.broken += Number(p.broken_blocks) || 0;
        existing.goodBlocks += Number(p.good_blocks) || 0;
      } else {
        map.set(week.sundayISO, {
          weekLabel: week.weekLabel,
          runs: 1,
          cement: Number(p.cement_bags_used) || 0,
          broken: Number(p.broken_blocks) || 0,
          goodBlocks: Number(p.good_blocks) || 0,
        });
      }
    });
    return map;
  }, [filtered]);

  // Totals
  const totalCement = filtered.reduce((acc, p) => acc + p.cement_bags_used, 0);
  const totalGoodBlocks = filtered.reduce((acc, p) => acc + p.good_blocks, 0);
  const totalBroken = filtered.reduce((acc, p) => acc + p.broken_blocks, 0);

  // Pagination for high-performance rendering on lower-spec PCs
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;

  React.useEffect(() => {
    setCurrentPage(1);
  }, [search, filterMachine, filterHcb, dateSortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginatedProductions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  React.useEffect(() => {
    const validIds = new Set(productions.map((p) => p.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [productions]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleIds = useMemo(
    () => paginatedProductions.map((r) => r.id),
    [paginatedProductions]
  );
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const visibleSet = new Set(visibleIds);
        return prev.filter((id) => !visibleSet.has(id));
      }
      const next = new Set(prev);
      visibleIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Production Records"
        subtitle="Manage daily casting shifts, panel yields, and finished good block additions"
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenQuickBroken}
              className="whitespace-nowrap shrink-0"
            >
              + Quick Broken HCB
            </Button>
            <Button onClick={handleOpenAdd}>
              + New Production
            </Button>
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="app-card p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:w-72">
          <input
            type="text"
            placeholder="Search date, operator, machine..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="app-input h-9 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            value={filterMachine}
            onChange={(e) => setFilterMachine(e.target.value)}
            className="app-input h-9 text-xs w-full sm:w-40"
          >
            <option value="all">All Machines</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} - {m.name}
              </option>
            ))}
          </select>

          <select
            value={filterHcb}
            onChange={(e) => setFilterHcb(e.target.value)}
            className="app-input h-9 text-xs w-full sm:w-40"
          >
            <option value="all">All HCB Types</option>
            {hcbTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code}
              </option>
            ))}
          </select>

          <select
            value={dateSortOrder}
            onChange={(e) => setDateSortOrder(e.target.value as DateSortOrder)}
            className="app-input h-9 text-xs w-full sm:w-36"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
        </div>
      </div>

      {/* Production Content */}
      {selectedIds.length > 0 && (
        <div className="sticky top-2 z-20 rounded border border-slate-900 bg-slate-900 px-3.5 py-2.5 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-black">
              {selectedIds.length} production {selectedIds.length === 1 ? "run" : "runs"} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded border border-white/30 px-2 py-0.5 text-[11px] font-bold hover:bg-white/10 cursor-pointer"
            >
              Clear
            </button>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setBulkDeleteOpen(true)}
            className="bg-rose-600 text-white hover:bg-rose-700"
          >
            Bulk Delete Selected ({selectedIds.length})
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title="No Production Records Found"
          description="Record daily block pressing runs to deduct cement and add finished HCB to yard inventory."
          action={
            <Button onClick={handleOpenAdd}>
              + Record Production
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="app-card hidden overflow-hidden lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-slate-50/50 dark:bg-white/5 text-xs uppercase text-muted-foreground font-semibold">
                    <th className="w-9 px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all production runs on page"
                        className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-2.5 text-left">Date</th>
                    <th className="px-3 py-2.5 text-left">Machine</th>
                    <th className="px-3 py-2.5 text-left">HCB Type</th>
                    <th className="px-3 py-2.5 text-right">Blk/Pnl</th>
                    <th className="px-3 py-2.5 text-right">Cement (Bags)</th>
                    <th className="px-3 py-2.5 text-right">Panels</th>
                    <th className="px-3 py-2.5 text-right">Total Blocks</th>
                    <th className="px-3 py-2.5 text-right text-red-500">Broken</th>
                    <th className="px-3 py-2.5 text-right font-bold text-primary dark:text-blue-400">Good Blocks</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {paginatedProductions.map((r, idx) => {
                    const machine = machines.find((m) => m.id === r.machine_id);
                    const hcb = hcbTypes.find((t) => t.id === r.hcb_type_id);
                    const week = getSundayToSaturdayWeek(r.date);
                    const prevWeek =
                      idx > 0 ? getSundayToSaturdayWeek(paginatedProductions[idx - 1].date) : null;
                    const isNewWeek = idx === 0 || prevWeek?.sundayISO !== week.sundayISO;
                    const weekStats = weeklyStatsMap.get(week.sundayISO);
                    const isSelected = selectedSet.has(r.id);

                    return (
                      <React.Fragment key={r.id}>
                        {isNewWeek && (
                          <tr
                            className={`bg-slate-100 dark:bg-slate-800/80 ${
                              idx > 0 ? "border-t-2 border-slate-900 dark:border-slate-300" : ""
                            }`}
                          >
                            <td colSpan={11} className="px-3 py-1.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-black text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                                  Week: {week.weekLabel}
                                </span>
                                {weekStats && (
                                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                                    {weekStats.runs} {weekStats.runs === 1 ? "run" : "runs"} ·{" "}
                                    {formatNumber(weekStats.cement)} bags ·{" "}
                                    {formatNumber(weekStats.goodBlocks)} good blocks
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                        <tr className={`transition ${isSelected ? "bg-amber-50/70" : "hover:bg-white/40 dark:hover:bg-white/5"}`}>
                          <td className="px-3 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOne(r.id)}
                              aria-label={`Select production run ${hcb?.code || ""} ${r.date}`}
                              className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap font-medium">
                            {formatDateWithDay(r.date)}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap font-bold text-foreground">
                            {machine?.code || r.machine_id}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap font-bold text-primary dark:text-blue-400">
                            {hcb?.code || r.hcb_type_id}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums font-semibold text-muted-foreground">
                            {r.blocks_per_panel}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{r.cement_bags_used}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                            {formatNumber(r.total_panels)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                            {formatNumber(r.total_blocks)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-red-600 font-semibold">
                            {r.broken_blocks}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums font-black text-emerald-600 dark:text-emerald-400 text-base">
                            {formatNumber(r.good_blocks)}
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => handleOpenEdit(r)}
                                title="Edit"
                                className="px-2 py-0.5 rounded border border-slate-300 text-foreground hover:bg-slate-100 text-xs font-bold cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => setDeleteId(r.id)}
                                title="Delete"
                                className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-primary/20 bg-primary/5 font-bold">
                    <td className="px-3 py-2.5" colSpan={5}>
                      Totals ({filtered.length} production runs)
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(totalCement)}</td>
                    <td className="px-3 py-2.5" colSpan={2}></td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-red-600">{formatNumber(totalBroken)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-primary dark:text-blue-400 text-base">
                      {formatNumber(totalGoodBlocks)}
                    </td>
                    <td className="px-3 py-2.5"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
            />
          </div>

          {/* Mobile Cards */}
          <div className="space-y-2.5 lg:hidden">
            {paginatedProductions.map((r, idx) => {
              const machine = machines.find((m) => m.id === r.machine_id);
              const hcb = hcbTypes.find((t) => t.id === r.hcb_type_id);
              const week = getSundayToSaturdayWeek(r.date);
              const prevWeek =
                idx > 0 ? getSundayToSaturdayWeek(paginatedProductions[idx - 1].date) : null;
              const isNewWeek = idx === 0 || prevWeek?.sundayISO !== week.sundayISO;
              const weekStats = weeklyStatsMap.get(week.sundayISO);

              return (
                <React.Fragment key={r.id}>
                  {isNewWeek && (
                    <div
                      className={`px-3 py-2 rounded border border-slate-300 bg-slate-100 flex flex-wrap items-center justify-between gap-1.5 text-xs ${
                        idx > 0 ? "mt-3 border-t-2 border-t-slate-900" : ""
                      }`}
                    >
                      <span className="font-black text-slate-900 uppercase tracking-wide">
                        Week: {week.weekLabel}
                      </span>
                      {weekStats && (
                        <span className="text-[11px] font-bold text-slate-700 tabular-nums">
                          {formatNumber(weekStats.goodBlocks)} blocks · {formatNumber(weekStats.cement)} bags
                        </span>
                      )}
                    </div>
                  )}
                  <div className={`app-card p-4 space-y-3 ${selectedSet.has(r.id) ? "ring-2 ring-slate-900 bg-amber-50/40" : ""}`}>
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={selectedSet.has(r.id)}
                          onChange={() => toggleSelectOne(r.id)}
                          aria-label={`Select production run ${hcb?.code || ""} ${r.date}`}
                          className="mt-1 h-4 w-4 rounded border-slate-300 cursor-pointer shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-foreground">{hcb?.code || "HCB"}</span>
                            <span className="rounded-full bg-blue-100 dark:bg-blue-950 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                              {machine?.code || r.machine_id}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">{formatDateWithDay(r.date)}</p>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <button
                          onClick={() => handleOpenEdit(r)}
                          className="px-2 py-0.5 rounded border border-slate-300 text-foreground text-xs font-bold cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => setDeleteId(r.id)}
                          className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 text-xs font-bold cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-white/20 dark:border-white/10">
                      <div className="app-card p-2">
                        <p className="text-[10px] uppercase font-bold text-muted-foreground">Cement</p>
                        <p className="text-sm font-bold text-foreground tabular-nums">{r.cement_bags_used} bags</p>
                      </div>
                      <div className="app-card p-2">
                        <p className="text-[10px] uppercase font-bold text-muted-foreground">Broken</p>
                        <p className="text-sm font-bold text-red-600 tabular-nums">{r.broken_blocks}</p>
                      </div>
                      <div className="app-card p-2 bg-emerald-500/10 border-emerald-400/30">
                        <p className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300">Good</p>
                        <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatNumber(r.good_blocks)}
                        </p>
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
            />
          </div>
        </>
      )}

      {/* Add / Edit Production Modal */}
      <ProductionFormModal
        open={modalOpen}
        onClose={closeProductionModal}
        editingRecord={editingRecord}
        initialFormData={initialModalFormData}
        draftRestored={draftRecovered}
      />

      {/* Quick Broken HCB Modal */}
      {quickBrokenOpen && (
        <div className="fixed inset-0 z-[65] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-base font-black text-foreground uppercase tracking-tight">
                Quick Broken HCB Entry
              </h3>
              <button
                type="button"
                onClick={() => setQuickBrokenOpen(false)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-muted-foreground mt-2">
              Record broken blocks by HCB type directly without deducting cement stock.
            </p>

            <form onSubmit={handleSaveQuickBroken} className="mt-3 space-y-3.5">
              <EthiopianDateInput
                label="Date"
                required
                value={quickBrokenData.date}
                onChange={(d) => setQuickBrokenData({ ...quickBrokenData, date: d })}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Machine *</label>
                  <select
                    required
                    value={quickBrokenData.machine_id}
                    onChange={(e) => setQuickBrokenData({ ...quickBrokenData, machine_id: e.target.value })}
                    className="app-input text-xs"
                  >
                    <option value="">-- Machine --</option>
                    {machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} - {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="app-label">HCB Type *</label>
                  <select
                    required
                    value={quickBrokenData.hcb_type_id}
                    onChange={(e) => setQuickBrokenData({ ...quickBrokenData, hcb_type_id: e.target.value })}
                    className="app-input text-xs"
                  >
                    <option value="">-- HCB Type --</option>
                    {hcbTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} - {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="app-label">Broken Blocks Quantity *</label>
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="e.g. 25"
                  value={quickBrokenData.broken_blocks ?? ""}
                  onChange={(e) => setQuickBrokenData({ ...quickBrokenData, broken_blocks: e.target.value as any })}
                  className="app-input"
                />
              </div>

              <div>
                <label className="app-label">Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Curing damage / handling breakage"
                  value={quickBrokenData.notes}
                  onChange={(e) => setQuickBrokenData({ ...quickBrokenData, notes: e.target.value })}
                  className="app-input text-xs"
                />
              </div>

              {quickBrokenError && (
                <div className="rounded-xl bg-red-100 dark:bg-red-950/80 p-3 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-300">
                  {quickBrokenError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button type="button" variant="outline" onClick={() => setQuickBrokenOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">
                  Save Broken HCB
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Production Record?"
        description="Deleting this production run will restore the used cement back into your inventory ledger and deduct the produced good blocks from stock."
        confirmLabel="Delete & Reverse Stock"
        onConfirm={() => {
          if (deleteId) {
            deleteProduction(deleteId);
            setDeleteId(null);
          }
        }}
      />

      {/* Bulk Delete Confirmation */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => !open && setBulkDeleteOpen(false)}
        title={`Delete ${selectedIds.length} Selected Production Records?`}
        description="Deleting these production runs will restore used cement back into inventory and deduct the produced good blocks from stock."
        confirmLabel={`Delete ${selectedIds.length} Records`}
        onConfirm={() => {
          if (selectedIds.length > 0) {
            const ok = deleteProductionsBulk(selectedIds);
            if (ok) {
              setSelectedIds([]);
              setBulkDeleteOpen(false);
            }
          }
        }}
      />
    </div>
  );
}
