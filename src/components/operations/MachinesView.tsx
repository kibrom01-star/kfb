import React, { useState } from "react";
import { useData } from "../../context/DataContext";
import type { Machine } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { Badge } from "../common/Badge";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatCurrency, formatNumber } from "../../lib/format";
import { useShortcutNew } from "../../lib/shortcuts";

export function MachinesView() {
  const { machines, addMachine, updateMachine, deleteMachine, getHcbStock, getCementStock, productions } = useData();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Machine | null>(null);
  const [formData, setFormData] = useState<{
    code: string;
    name: string;
    status: "active" | "maintenance" | "idle" | "";
    operator_name: string;
    machine_operator_rate: number;
    mixer_operator_name: string;
    mixer_operator_rate: number;
    notes: string;
  }>({
    code: "",
    name: "",
    status: "",
    operator_name: "",
    machine_operator_rate: "" as unknown as number,
    mixer_operator_name: "",
    mixer_operator_rate: "" as unknown as number,
    notes: "",
  });

  const handleOpenAdd = () => {
    setEditingMachine(null);
    setFormData({
      code: `M${machines.length + 1}`,
      name: "",
      status: "",
      operator_name: "",
      machine_operator_rate: "" as unknown as number,
      mixer_operator_name: "",
      mixer_operator_rate: "" as unknown as number,
      notes: "",
    });
    setModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  const handleOpenEdit = (m: Machine) => {
    setEditingMachine(m);
    setFormData({
      code: m.code,
      name: m.name,
      status: m.status,
      operator_name: m.operator_name || "",
      machine_operator_rate: m.machine_operator_rate ?? ("" as unknown as number),
      mixer_operator_name: m.mixer_operator_name || "",
      mixer_operator_rate: m.mixer_operator_rate ?? ("" as unknown as number),
      notes: m.notes || "",
    });
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.code.trim() || !formData.status) return;

    const payload = {
      ...formData,
      status: formData.status,
    };

    if (editingMachine) {
      updateMachine(editingMachine.id, payload);
    } else {
      addMachine(payload);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Block Press Machines"
        subtitle="Manage block pressing equipment lines (M1, M2, M3), operators, and stock allocations"
        actions={
          <Button onClick={handleOpenAdd}>
            + Add Machine
          </Button>
        }
      />


      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {machines.map((m) => {
          const currentYardStock = getHcbStock(m.id);
          const currentCementStock = getCementStock(m.id);
          const machineProductions = productions.filter((p) => p.machine_id === m.id);
          const lifetimeBlocks = machineProductions.reduce((acc, p) => acc + p.good_blocks, 0);

          return (
            <div key={m.id} className="app-card p-5 space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-black text-foreground">{m.code}</span>
                    <Badge
                      tone={
                        m.status === "active"
                          ? "success"
                          : m.status === "maintenance"
                          ? "warning"
                          : "neutral"
                      }
                    >
                      {(m.status || "active").toUpperCase()}
                    </Badge>
                  </div>
                  <p className="text-sm font-semibold text-muted-foreground">{m.name}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(m)}
                    className="px-2.5 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(m)}
                    disabled={machines.length <= 1}
                    title={machines.length <= 1 ? "At least one machine is required" : `Delete ${m.code}`}
                    className="px-2.5 py-1 rounded border border-rose-300 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {/* Dedicated Operator and Mixer Operator Display with Machine-Specific Rates */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg bg-black/[0.03] dark:bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold text-muted-foreground">Machine Operator</p>
                    {m.machine_operator_rate ? (
                      <span className="text-[10px] font-black text-primary dark:text-blue-400 tabular-nums">
                        {formatCurrency(m.machine_operator_rate)}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs font-bold text-foreground truncate mt-0.5">
                    {m.operator_name || <span className="text-muted-foreground italic font-normal">Unassigned</span>}
                  </p>
                </div>
                <div className="rounded-lg bg-black/[0.03] dark:bg-white/[0.03] p-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold text-muted-foreground">Mixer Operator</p>
                    {m.mixer_operator_rate ? (
                      <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 tabular-nums">
                        {formatCurrency(m.mixer_operator_rate)}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs font-bold text-foreground truncate mt-0.5">
                    {m.mixer_operator_name || <span className="text-muted-foreground italic font-normal">Unassigned</span>}
                  </p>
                </div>
              </div>

              {m.notes && <p className="text-xs text-muted-foreground italic">{m.notes}</p>}

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60">
                <div className="app-card p-2.5">
                  <p className="text-[10px] font-bold text-muted-foreground">Cement Stock</p>
                  <p className="text-sm font-black text-blue-600 dark:text-blue-400 tabular-nums mt-0.5">
                    {formatNumber(currentCementStock)} Bags
                  </p>
                </div>
                <div className="app-card p-2.5">
                  <p className="text-[10px] font-bold text-muted-foreground">Block Yard Stock</p>
                  <p className="text-sm font-black text-primary dark:text-blue-400 tabular-nums mt-0.5">
                    {formatNumber(currentYardStock)} Blocks
                  </p>
                </div>
                <div className="app-card p-2.5">
                  <p className="text-[10px] font-bold text-muted-foreground">Lifetime Output</p>
                  <p className="text-sm font-black text-foreground tabular-nums mt-0.5">
                    {formatNumber(lifetimeBlocks)} Blocks
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Machine Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <h3 className="text-lg font-black text-foreground">
                {editingMachine ? "Edit Machine" : "Add Machine"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Code</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. M3"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                    className="app-input uppercase font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Status *</label>
                  <select
                    required
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as "active" | "maintenance" | "idle" | "" })}
                    className="app-input"
                  >
                    <option value="">-- Select Status --</option>
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="idle">Idle</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="app-label">Machine Name / Type</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Machine 3 (Hydraulic)"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="app-input"
                />
              </div>

              {/* Separate Operator and Mixer Operator Fields with Own Rates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5 p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-black/5 dark:border-white/5">
                  <label className="app-label">Machine Operator Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Alemayehu T."
                    value={formData.operator_name}
                    onChange={(e) => setFormData({ ...formData, operator_name: e.target.value })}
                    className="app-input"
                  />
                  <label className="app-label mt-1">Weekly Operator Rate (ETB)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="2800"
                    value={formData.machine_operator_rate}
                    onChange={(e) => setFormData({ ...formData, machine_operator_rate: e.target.value as any })}
                    className="app-input"
                  />
                </div>
                <div className="space-y-1.5 p-3 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-black/5 dark:border-white/5">
                  <label className="app-label">Mixer Operator Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Dawit K."
                    value={formData.mixer_operator_name}
                    onChange={(e) => setFormData({ ...formData, mixer_operator_name: e.target.value })}
                    className="app-input"
                  />
                  <label className="app-label mt-1">Weekly Mixer Rate (ETB)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="2500"
                    value={formData.mixer_operator_rate}
                    onChange={(e) => setFormData({ ...formData, mixer_operator_rate: e.target.value as any })}
                    className="app-input"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Notes</label>
                <input
                  type="text"
                  placeholder="Maintenance notes or capacity specs"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="app-input"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">Save Machine</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={`Delete Machine ${deleteTarget?.code || ""}?`}
        description={
          deleteTarget
            ? `Are you sure you want to delete machine ${deleteTarget.code} (${deleteTarget.name})? Existing historical production and sales records will remain intact, while this machine will be removed from active selection.`
            : ""
        }
        confirmLabel="Delete Machine"
        onConfirm={() => {
          if (deleteTarget) {
            deleteMachine(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
