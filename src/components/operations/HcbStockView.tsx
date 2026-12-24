import React, { useState, useMemo } from "react";
import { useData } from "../../context/DataContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { formatNumber, formatDate, formatCurrency, todayISO } from "../../lib/format";
import { normalizeLegacyHcbDescription } from "../../lib/constants";
import type { HcbStockTransaction } from "../../types";
import { sortByDateOrder, type DateSortOrder } from "../../lib/dateSort";

export function HcbStockView() {
  const {
    hcbTransactions,
    machines,
    hcbTypes,
    addHcbType,
    updateHcbType,
    deleteHcbType,
    getHcbStock,
    hcbStockMatrix,
    hcbValuationRates,
    setHcbValuationRate,
    totalHcbStockValue,
    addHcbPreStock,
    deleteHcbPreStock,
  } = useData();

  // Filters & Search
  const [selectedMachine, setSelectedMachine] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [movementFilter, setMovementFilter] = useState<"all" | "Production" | "Sale" | "Opening Stock">("all");
  const [search, setSearch] = useState("");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  // Add HCB Type Modal State
  const [isHcbTypeModalOpen, setIsHcbTypeModalOpen] = useState(false);
  const [newTypeCode, setNewTypeCode] = useState("");
  const [newTypeName, setNewTypeName] = useState("");
  const [newBlocksPerPanel, setNewBlocksPerPanel] = useState("4");
  const [newPanelsPerBag, setNewPanelsPerBag] = useState("15");
  const [newDefaultPrice, setNewDefaultPrice] = useState("30");
  const [newDescription, setNewDescription] = useState("");

  // Edit HCB Type Modal State
  const [editingType, setEditingType] = useState<(typeof hcbTypes)[0] | null>(null);
  const [editTypeCode, setEditTypeCode] = useState("");
  const [editTypeName, setEditTypeName] = useState("");
  const [editBlocksPerPanel, setEditBlocksPerPanel] = useState("4");
  const [editPanelsPerBag, setEditPanelsPerBag] = useState("15");
  const [editDefaultPrice, setEditDefaultPrice] = useState("30");
  const [editDescription, setEditDescription] = useState("");
  const [typeToDeleteId, setTypeToDeleteId] = useState<string | null>(null);

  const openEditTypeModal = (t: (typeof hcbTypes)[0]) => {
    setEditingType(t);
    setEditTypeCode(t.code);
    setEditTypeName(t.name);
    setEditBlocksPerPanel(String(t.blocks_per_panel || 4));
    setEditPanelsPerBag(String(t.panels_per_cement_bag ?? 15));
    setEditDefaultPrice(String(t.default_price || 30));
    setEditDescription(normalizeLegacyHcbDescription(t.code, t.description));
  };

  const handleSaveEditType = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingType) return;
    if (!editTypeCode.trim() || !editTypeName.trim()) return;

    updateHcbType(editingType.id, {
      code: editTypeCode.trim().toUpperCase(),
      name: editTypeName.trim(),
      blocks_per_panel: Math.max(1, Number(editBlocksPerPanel) || 1),
      panels_per_cement_bag: Math.max(1, Number(editPanelsPerBag) || 1),
      default_price: Math.max(0, Number(editDefaultPrice) || 0),
      description: editDescription.trim() || undefined,
    });
    setEditingType(null);
  };

  const handleConfirmDeleteType = () => {
    if (typeToDeleteId) {
      deleteHcbType(typeToDeleteId);
      setTypeToDeleteId(null);
      if (editingType && editingType.id === typeToDeleteId) {
        setEditingType(null);
      }
    }
  };

  // Pre-stock Modal State
  const [isPreStockModalOpen, setIsPreStockModalOpen] = useState(false);
  const [preMachineId, setPreMachineId] = useState<string>("");
  const [preTypeId, setPreTypeId] = useState<string>("");
  const [preQuantity, setPreQuantity] = useState<string>("");
  const [preDate, setPreDate] = useState<string>(todayISO());
  const [preNotes, setPreNotes] = useState<string>("Previous stock left over / Opening balance");

  // Deletion confirm dialog
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  // Total blocks in yard across all types
  const totalBlocksInYard = useMemo(() => {
    return hcbTypes.reduce((sum, t) => sum + getHcbStock(undefined, t.id), 0);
  }, [hcbTypes, getHcbStock]);

  const preStockTxs = useMemo(() => {
    return sortByDateOrder(
      hcbTransactions.filter((tx: HcbStockTransaction) => tx.type === "Opening Stock"),
      (tx) => tx.date,
      "desc"
    );
  }, [hcbTransactions]);

  const totalPreStockBlocks = useMemo(() => {
    return preStockTxs.reduce((sum: number, tx: HcbStockTransaction) => sum + (Number(tx.quantity) || 0), 0);
  }, [preStockTxs]);

  // Filtered transactions for the ledger
  const filteredTxs = useMemo(() => {
    const matching = hcbTransactions.filter((tx: HcbStockTransaction) => {
      if (selectedMachine !== "all" && tx.machine_id !== selectedMachine) return false;
      if (selectedType !== "all" && tx.hcb_type_id !== selectedType) return false;
      if (movementFilter !== "all" && tx.type !== movementFilter) return false;
      if (search.trim()) {
        const query = search.toLowerCase();
        const m = machines.find((mac) => mac.id === tx.machine_id);
        const t = hcbTypes.find((typ) => typ.id === tx.hcb_type_id);
        const matchNote = (tx.notes || "").toLowerCase().includes(query);
        const matchType = tx.type.toLowerCase().includes(query);
        const matchCode = (t?.code || "").toLowerCase().includes(query);
        const matchM = (m?.name || "").toLowerCase().includes(query);
        if (!matchNote && !matchType && !matchCode && !matchM) return false;
      }
      return true;
    });
    return sortByDateOrder(matching, (tx) => tx.date, dateSortOrder);
  }, [hcbTransactions, selectedMachine, selectedType, movementFilter, search, machines, hcbTypes, dateSortOrder]);

  const handleCreatePreStock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!preMachineId || !preTypeId) return;
    const qty = parseInt(preQuantity, 10);
    if (!qty || qty <= 0) return;

    const ok = addHcbPreStock({
      machine_id: preMachineId,
      hcb_type_id: preTypeId,
      quantity: qty,
      date: preDate || todayISO(),
      notes: preNotes.trim() || "Previous stock left over",
    });

    if (ok) {
      setPreMachineId("");
      setPreTypeId("");
      setPreQuantity("");
      setPreNotes("Previous stock left over / Opening balance");
      // Keep modal open so user can input another type or view updated list
    }
  };

  const handleConfirmDelete = () => {
    if (deleteTargetId) {
      deleteHcbPreStock(deleteTargetId);
      setDeleteTargetId(null);
    }
  };

  const handleCreateHcbType = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeCode.trim() || !newTypeName.trim()) return;
    addHcbType({
      code: newTypeCode.trim().toUpperCase(),
      name: newTypeName.trim(),
      blocks_per_panel: Number(newBlocksPerPanel) || 4,
      panels_per_cement_bag: Math.max(1, Number(newPanelsPerBag) || 15),
      default_price: Number(newDefaultPrice) || 30,
      description: newDescription.trim() || undefined,
    });
    setNewTypeCode("");
    setNewTypeName("");
    setNewBlocksPerPanel("4");
    setNewPanelsPerBag("15");
    setNewDefaultPrice("30");
    setNewDescription("");
    setIsHcbTypeModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <PageHeader
          title="HCB Finished Goods &amp; Stock Valuation"
          subtitle="Live multi-machine yard inventory, current value in Br per block type, and pre-stock leftover management"
        />
        <div className="flex items-center gap-2">
          <Button
            onClick={() => setIsHcbTypeModalOpen(true)}
            variant="outline"
            className="cursor-pointer font-bold text-xs"
          >
            + Add Block Type
          </Button>
          <Button
            onClick={() => {
              setPreTypeId("");
              setIsPreStockModalOpen(true);
            }}
            className="cursor-pointer font-bold text-xs"
          >
            + Input Pre-Stock Left Over
          </Button>
        </div>
      </div>

      {/* Top Asset & Inventory Scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="app-card p-5 border-l-4 border-l-primary bg-white">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
            Total Finished Blocks
          </p>
          <p className="text-3xl font-black text-foreground mt-1 tabular-nums">
            {formatNumber(totalBlocksInYard)}
            <span className="text-xs font-bold text-muted-foreground ml-1.5">pcs in yard</span>
          </p>
        </div>

        <div className="app-card p-5 border-l-4 border-l-emerald-500 bg-white">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
            Total Stock Asset Value
          </p>
          <p className="text-3xl font-black text-emerald-700 mt-1 tabular-nums">
            {formatCurrency(totalHcbStockValue)}
          </p>
          <p className="text-xs text-emerald-700 font-semibold mt-1">
            Calculated live from current value in Br
          </p>
        </div>

        <div className="app-card p-5 border-l-4 border-l-purple-500 bg-white sm:col-span-2 lg:col-span-1">
          <p className="text-[11px] font-black uppercase tracking-wider text-muted-foreground">
            Pre-Stock (Opening Leftovers)
          </p>
          <p className="text-3xl font-black text-purple-700 mt-1 tabular-nums">
            {formatNumber(totalPreStockBlocks)}
            <span className="text-xs font-bold text-muted-foreground ml-1.5">pcs recorded</span>
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-xs text-purple-700 font-semibold">
              {preStockTxs.length} opening entries
            </span>
            <button
              type="button"
              onClick={() => {
                setPreTypeId("");
                setIsPreStockModalOpen(true);
              }}
              className="text-xs font-bold text-purple-700 underline hover:text-purple-800 cursor-pointer"
            >
              Manage leftovers
            </button>
          </div>
        </div>
      </div>

      {/* Stock Matrix Cards by Type with Current Value in Br Input Box */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-base font-black text-foreground">Stock Inventory &amp; Unit Valuation</h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {hcbTypes.map((t) => {
            const totalStock = getHcbStock(undefined, t.id);
            const currentRate = hcbValuationRates[t.id] ?? t.default_price ?? 30;
            const stockAssetVal = totalStock * currentRate;

            return (
              <div
                key={t.id}
                className="app-card p-4 space-y-3.5 border-t-4 border-t-primary/70 transition hover:shadow-md"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="inline-block px-2 py-0.5 rounded bg-primary/10 text-primary font-black text-xs">
                        {t.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditTypeModal(t)}
                        title={`Edit ${t.code} Specifications`}
                        className="px-2 py-0.5 rounded border border-slate-300 text-foreground hover:bg-slate-100 text-[10px] font-bold cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                    <h4 className="font-bold text-foreground text-sm mt-1">{t.name}</h4>
                    <span className="text-[10px] text-muted-foreground font-semibold">
                      {t.blocks_per_panel} blk / panel · {t.panels_per_cement_bag ?? 15} pnl / bag
                    </span>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-black text-foreground tabular-nums">
                      {formatNumber(totalStock)}
                    </p>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Blocks in Yard</p>
                  </div>
                </div>

                {/* Input box for current value in Br */}
                <div className="p-2.5 rounded bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <label
                      htmlFor={`val-rate-${t.id}`}
                      className="text-slate-600 uppercase tracking-wider"
                    >
                      Current Value:
                    </label>
                    <span className="text-emerald-700 font-black tabular-nums">
                      {formatCurrency(stockAssetVal)}
                    </span>
                  </div>

                  <div className="relative">
                    <input
                      id={`val-rate-${t.id}`}
                      type="number"
                      min="0"
                      step="0.5"
                      value={currentRate}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setHcbValuationRate(t.id, isNaN(val) ? 0 : val);
                      }}
                      className="app-input h-8 text-xs font-black text-foreground pl-3 pr-14 bg-white"
                      placeholder="0.00"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-muted-foreground uppercase pointer-events-none">
                      Br / pc
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground flex justify-between">
                    <span>Asset value:</span>
                    <span className="font-semibold text-slate-700">
                      {formatNumber(totalStock)} × {formatCurrency(currentRate)}
                    </span>
                  </p>
                </div>

                {/* Machine line breakdown */}
                <div className="pt-2 border-t border-border/60 space-y-1 text-xs">
                  <p className="text-[10px] font-extrabold uppercase text-muted-foreground tracking-wider mb-1">
                    Machine Line Stock:
                  </p>
                  {machines.map((m) => {
                    const qty = hcbStockMatrix[`${m.id}|${t.id}`] || 0;
                    return (
                      <div key={m.id} className="flex justify-between items-center text-muted-foreground">
                        <span className="truncate">{m.code} ({m.name.split(" ")[0]}):</span>
                        <span className="font-bold text-foreground tabular-nums">
                          {formatNumber(qty)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filter and search bar */}
      <div className="app-card p-4 flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="w-full md:w-72">
          <input
            type="text"
            placeholder="Search notes, type, machine..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="app-input h-9 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <select
            value={movementFilter}
            onChange={(e) => setMovementFilter(e.target.value as any)}
            className="app-input h-9 text-xs w-full sm:w-40"
          >
            <option value="all">All Movements</option>
            <option value="Production">Production (+)</option>
            <option value="Sale">Sales (-)</option>
            <option value="Opening Stock">Opening Stock / Pre-Stock</option>
          </select>

          <select
            value={selectedMachine}
            onChange={(e) => setSelectedMachine(e.target.value)}
            className="app-input h-9 text-xs w-full sm:w-36"
          >
            <option value="all">All Machines</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} - {m.name}
              </option>
            ))}
          </select>

          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            className="app-input h-9 text-xs w-full sm:w-36"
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

      {/* Transaction Ledger Table */}
      <div className="app-card overflow-hidden">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-foreground">HCB Stock Ledger Movements</h3>
          </div>
          <span className="text-xs font-semibold text-muted-foreground">
            {filteredTxs.length} record(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-slate-50 text-xs uppercase text-muted-foreground font-semibold">
                <th className="px-3 py-2.5 text-left">Date</th>
                <th className="px-3 py-2.5 text-left">Movement Type</th>
                <th className="px-3 py-2.5 text-left">Block Type</th>
                <th className="px-3 py-2.5 text-left">Machine</th>
                <th className="px-3 py-2.5 text-right">Quantity</th>
                <th className="px-3 py-2.5 text-left">Reference / Notes</th>
                <th className="px-3 py-2.5 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredTxs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    No stock ledger records found matching selected filters.
                  </td>
                </tr>
              ) : (
                filteredTxs.map((tx: HcbStockTransaction) => {
                  const hcb = hcbTypes.find((t) => t.id === tx.hcb_type_id);
                  const m = machines.find((mac) => mac.id === tx.machine_id);
                  const isPositive = tx.quantity > 0;
                  const isPreStock = tx.type === "Opening Stock";

                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/80 transition">
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(tx.date)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-bold text-xs">
                        {isPreStock ? (
                          <span className="inline-flex items-center text-purple-700 bg-purple-100 px-2 py-0.5 rounded">
                            Opening Stock (Pre-Stock)
                          </span>
                        ) : isPositive ? (
                          <span className="inline-flex items-center text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                            (+In) {tx.type}
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                            (-Out) {tx.type}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-foreground">
                        {hcb?.code || tx.hcb_type_id}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground font-semibold">
                        {m?.code || tx.machine_id}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right tabular-nums font-black text-sm ${
                          isPreStock
                            ? "text-purple-700"
                            : isPositive
                            ? "text-emerald-700"
                            : "text-amber-700"
                        }`}
                      >
                        {isPositive ? `+${formatNumber(tx.quantity)}` : formatNumber(tx.quantity)}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        {tx.notes || "-"}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {isPreStock ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTargetId(tx.id)}
                            className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                            title="Delete opening pre-stock record"
                          >
                            Delete
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground/50">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Input Pre-Stock Left Over Modal */}
      {isPreStockModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-xl w-full p-5 rounded border border-slate-400 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div>
                <h3 className="text-lg font-black text-foreground">
                  Input Previous Stock Left Over (Pre-Stock)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Record opening inventory balances or leftover blocks to accurately reflect current yard stock
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPreStockModalOpen(false)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreatePreStock} className="space-y-4 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Machine Line <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={preMachineId}
                    onChange={(e) => setPreMachineId(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  >
                    <option value="">-- Select Machine --</option>
                    {machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} - {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    HCB Block Type <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={preTypeId}
                    onChange={(e) => setPreTypeId(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  >
                    <option value="">-- Select HCB Type --</option>
                    {hcbTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.code} ({t.name})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Leftover Quantity (Pieces) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 1500"
                    value={preQuantity}
                    onChange={(e) => setPreQuantity(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <EthiopianDateInput
                  label="Opening Date"
                  required
                  compact
                  value={preDate}
                  onChange={(d) => setPreDate(d)}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Notes / Reference
                </label>
                <input
                  type="text"
                  placeholder="e.g. Previous physical count before system setup"
                  value={preNotes}
                  onChange={(e) => setPreNotes(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsPreStockModalOpen(false)}
                  className="cursor-pointer text-xs"
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  className="cursor-pointer text-xs font-bold bg-purple-700 hover:bg-purple-800 text-white"
                >
                  + Add Pre-Stock Leftover
                </Button>
              </div>
            </form>

            {/* List of previously entered opening stocks */}
            <div className="pt-4 border-t border-border/60 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Recorded Pre-Stock Leftovers ({preStockTxs.length})
                </h4>
                <span className="text-xs font-extrabold text-purple-700 tabular-nums">
                  Total: {formatNumber(totalPreStockBlocks)} pcs
                </span>
              </div>

              {preStockTxs.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 text-center text-xs text-muted-foreground">
                  No pre-stock leftovers recorded yet. Use the form above to input opening balances.
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {preStockTxs.map((tx: HcbStockTransaction) => {
                    const hcb = hcbTypes.find((t) => t.id === tx.hcb_type_id);
                    const m = machines.find((mac) => mac.id === tx.machine_id);
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs transition"
                      >
                        <div className="space-y-0.5">
                          <p className="font-bold text-foreground">
                            {formatNumber(tx.quantity)} pcs — {hcb?.code || tx.hcb_type_id}
                            <span className="text-muted-foreground font-normal ml-2">
                              ({m?.code || tx.machine_id})
                            </span>
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatDate(tx.date)} • {tx.notes || "Opening balance"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDeleteTargetId(tx.id)}
                          className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                          title="Remove pre-stock"
                        >
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add HCB Block Type Modal */}
      {isHcbTypeModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-lg w-full p-5 rounded border border-slate-400 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div>
                <h3 className="text-lg font-black text-foreground">Add New HCB Block Type</h3>
                <p className="text-xs text-muted-foreground">
                  Create a custom block type (e.g. HCB 25, Hourdis, Partition Slab) with default valuation and molding spec
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsHcbTypeModalOpen(false)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreateHcbType} className="space-y-4 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Block Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HCB 25"
                    value={newTypeCode}
                    onChange={(e) => setNewTypeCode(e.target.value)}
                    className="app-input h-9 text-xs font-bold uppercase"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Display Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 25cm Hollow"
                    value={newTypeName}
                    onChange={(e) => setNewTypeName(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Blocks Per Panel <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 4"
                    value={newBlocksPerPanel}
                    onChange={(e) => setNewBlocksPerPanel(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Panels Per Bag (Cement) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    placeholder="e.g. 15"
                    value={newPanelsPerBag}
                    onChange={(e) => setNewPanelsPerBag(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Default Price (Br / pc) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    placeholder="e.g. 35"
                    value={newDefaultPrice}
                    onChange={(e) => setNewDefaultPrice(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Description / Specifications
                </label>
                <input
                  type="text"
                  placeholder="e.g. Heavy duty load-bearing wall block"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsHcbTypeModalOpen(false)}
                  className="cursor-pointer text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="cursor-pointer text-xs font-bold"
                >
                  Save Block Type
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit HCB Block Type Modal */}
      {editingType && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-lg w-full p-5 rounded border border-slate-400 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div>
                <h3 className="text-lg font-black text-foreground">
                  Edit Block Type: {editingType.code}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Update block dimensions, name, machine panel yield, and standard unit selling price
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingType(null)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveEditType} className="space-y-4 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Block Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HCB 20"
                    value={editTypeCode}
                    onChange={(e) => setEditTypeCode(e.target.value)}
                    className="app-input h-9 text-xs font-bold uppercase"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Display Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 20cm Hollow Block"
                    value={editTypeName}
                    onChange={(e) => setEditTypeName(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Blocks Per Panel (Yield) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 4"
                    value={editBlocksPerPanel}
                    onChange={(e) => setEditBlocksPerPanel(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Panels Per Bag (Cement) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    placeholder="e.g. 15"
                    value={editPanelsPerBag}
                    onChange={(e) => setEditPanelsPerBag(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Default Price (Br / pc) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    placeholder="e.g. 34"
                    value={editDefaultPrice}
                    onChange={(e) => setEditDefaultPrice(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Description / Specifications
                </label>
                <input
                  type="text"
                  placeholder="e.g. Load bearing external wall block"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setTypeToDeleteId(editingType.id)}
                  className="text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 px-3 py-1.5 rounded border border-rose-300 cursor-pointer"
                >
                  Delete Type
                </button>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingType(null)}
                    className="cursor-pointer text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="cursor-pointer text-xs font-bold"
                  >
                    Save Changes
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Block Type Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(typeToDeleteId)}
        onOpenChange={(open) => !open && setTypeToDeleteId(null)}
        title="Delete HCB Block Type"
        description="Are you sure you want to remove this block type from your system catalog? Any historical records with this type code will remain in ledger history."
        confirmLabel="Delete Block Type"
        cancelLabel="Cancel"
        variant="destructive"
        onConfirm={handleConfirmDeleteType}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => !open && setDeleteTargetId(null)}
        title="Delete Pre-Stock Entry"
        description="Are you sure you want to remove this opening stock leftover record? The blocks will be immediately subtracted from the yard inventory balance."
        confirmLabel="Delete Pre-Stock"
        cancelLabel="Cancel"
        variant="destructive"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
