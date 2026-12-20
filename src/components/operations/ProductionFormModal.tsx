import React, { useEffect, useMemo, useState } from "react";
import { useData } from "../../context/DataContext";
import type { ProductionRecord } from "../../types";
import { Button } from "../common/Button";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { todayISO } from "../../lib/format";
import { clearDraft, saveDraft } from "../../lib/draftStorage";

export interface ProductionFormState {
  date: string;
  machine_id: string;
  hcb_type_id: string;
  cement_bags_used: number;
  panels_per_cement_bag: number;
  blocks_per_panel: number;
  broken_blocks: number;
  notes: string;
}

export function createEmptyProductionFormData(): ProductionFormState {
  return {
    date: todayISO(),
    machine_id: "",
    hcb_type_id: "",
    cement_bags_used: "" as unknown as number,
    panels_per_cement_bag: "" as unknown as number,
    blocks_per_panel: "" as unknown as number,
    broken_blocks: "" as unknown as number,
    notes: "",
  };
}

interface ProductionFormModalProps {
  open: boolean;
  onClose: () => void;
  editingRecord?: ProductionRecord | null;
  initialFormData?: ProductionFormState | null;
  draftRestored?: boolean;
}

export function ProductionFormModal({
  open,
  onClose,
  editingRecord = null,
  initialFormData = null,
  draftRestored = false,
}: ProductionFormModalProps) {
  const {
    createProduction,
    updateProduction,
    machines,
    hcbTypes,
    cementStockBags,
  } = useData();

  const [formData, setFormData] = useState<ProductionFormState>(() =>
    initialFormData || createEmptyProductionFormData()
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [draftRecovered, setDraftRecovered] = useState<boolean>(draftRestored);

  useEffect(() => {
    if (!open) return;
    if (initialFormData) {
      setFormData(initialFormData);
    } else if (editingRecord) {
      setFormData({
        date: editingRecord.date,
        machine_id: editingRecord.machine_id,
        hcb_type_id: editingRecord.hcb_type_id,
        cement_bags_used: editingRecord.cement_bags_used,
        panels_per_cement_bag: editingRecord.panels_per_cement_bag,
        blocks_per_panel: editingRecord.blocks_per_panel,
        broken_blocks: editingRecord.broken_blocks,
        notes: editingRecord.notes || "",
      });
    } else {
      setFormData(createEmptyProductionFormData());
    }
    setFormError(null);
    setDraftRecovered(Boolean(draftRestored));
  }, [open, editingRecord, initialFormData, draftRestored]);

  useEffect(() => {
    if (!open) return;
    saveDraft(
      "production_form",
      { editingRecord, formData },
      {
        isOpen: true,
        summary: formData.cement_bags_used ? `${formData.cement_bags_used} bags` : "Draft",
      }
    );
  }, [open, editingRecord, formData]);

  const handleClose = () => {
    clearDraft("production_form");
    setFormError(null);
    setDraftRecovered(false);
    onClose();
  };

  // Live calculations for the form
  const livePanels = useMemo(() => {
    return Math.round(
      (Number(formData.cement_bags_used) || 0) * (Number(formData.panels_per_cement_bag) || 0)
    );
  }, [formData.cement_bags_used, formData.panels_per_cement_bag]);

  const liveTotalBlocks = useMemo(() => {
    return livePanels * (Number(formData.blocks_per_panel) || 0);
  }, [livePanels, formData.blocks_per_panel]);

  const liveGoodBlocks = useMemo(() => {
    return Math.max(0, liveTotalBlocks - (Number(formData.broken_blocks) || 0));
  }, [liveTotalBlocks, formData.broken_blocks]);

  // When HCB type changes in form
  const handleHcbTypeChange = (typeId: string) => {
    const selectedType = hcbTypes.find((t) => t.id === typeId);
    setFormData((prev) => ({
      ...prev,
      hcb_type_id: typeId,
      blocks_per_panel: selectedType ? selectedType.blocks_per_panel : ("" as unknown as number),
      panels_per_cement_bag: selectedType
        ? (selectedType.panels_per_cement_bag ?? 15)
        : ("" as unknown as number),
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formData.machine_id) {
      setFormError("Please select a Machine.");
      return;
    }

    if (!formData.hcb_type_id) {
      setFormError("Please select an HCB Type.");
      return;
    }

    const cementUsed = Number(formData.cement_bags_used);
    if (!cementUsed || cementUsed <= 0) {
      setFormError("Please enter valid cement bags used.");
      return;
    }

    if (!editingRecord && cementUsed > cementStockBags) {
      setFormError(`Insufficient cement stock! Yard has ${cementStockBags} bags available.`);
      return;
    }

    const broken = Number(formData.broken_blocks) || 0;
    if (broken > liveTotalBlocks) {
      setFormError(`Broken blocks cannot exceed total produced blocks (${liveTotalBlocks}).`);
      return;
    }

    if (editingRecord) {
      const ok = updateProduction(editingRecord.id, {
        date: formData.date,
        machine_id: formData.machine_id,
        hcb_type_id: formData.hcb_type_id,
        cement_bags_used: cementUsed,
        panels_per_cement_bag: Number(formData.panels_per_cement_bag) || 15,
        blocks_per_panel: Number(formData.blocks_per_panel) || 4,
        broken_blocks: broken,
        notes: formData.notes,
      });
      if (ok) handleClose();
    } else {
      const ok = createProduction({
        date: formData.date,
        machine_id: formData.machine_id,
        hcb_type_id: formData.hcb_type_id,
        cement_bags_used: cementUsed,
        panels_per_cement_bag: Number(formData.panels_per_cement_bag) || 15,
        blocks_per_panel: Number(formData.blocks_per_panel) || 4,
        broken_blocks: broken,
        notes: formData.notes,
      });
      if (ok) handleClose();
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
      <div className="glass-popup w-full max-w-lg my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400">
        <div className="flex items-center justify-between pb-3 border-b border-slate-300">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-black text-foreground">
              {editingRecord ? "Edit Production Record" : "Record Production"}
            </h3>
            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
              {draftRecovered ? "Draft Restored" : "Auto-Saved"}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Auto-inventory notice */}
        <div className="mt-3 text-xs font-semibold text-emerald-700 bg-transparent border-0 px-0.5">
          Auto-inventory: Recording production will deduct used cement from yard stock and credit good blocks to finished inventory.
        </div>

        <form onSubmit={handleSave} className="mt-3 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <EthiopianDateInput
              label="Production Date"
              required
              value={formData.date}
              onChange={(d) => setFormData({ ...formData, date: d })}
            />

            <div>
              <label className="app-label">Machine *</label>
              <select
                required
                value={formData.machine_id}
                onChange={(e) => setFormData({ ...formData, machine_id: e.target.value })}
                className="app-input"
              >
                <option value="">-- Select Machine --</option>
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} - {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="app-label">HCB Type</label>
              <select
                required
                value={formData.hcb_type_id}
                onChange={(e) => handleHcbTypeChange(e.target.value)}
                className="app-input"
              >
                <option value="">-- Select HCB Type --</option>
                {hcbTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="app-label">
                Cement Bags Used <span className="text-primary font-bold">(Avail: {cementStockBags})</span>
              </label>
              <input
                type="number"
                step="any"
                min="1"
                required
                placeholder="Enter cement bags"
                value={formData.cement_bags_used ?? ""}
                onChange={(e) => setFormData({ ...formData, cement_bags_used: e.target.value as any })}
                className="app-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="app-label">Panels / Bag</label>
              <input
                type="number"
                step="any"
                min="1"
                required
                placeholder="Panels"
                value={formData.panels_per_cement_bag ?? ""}
                onChange={(e) => setFormData({ ...formData, panels_per_cement_bag: e.target.value as any })}
                className="app-input"
              />
            </div>

            <div>
              <label className="app-label">Blocks / Panel</label>
              <input
                type="number"
                step="any"
                min="1"
                required
                placeholder="Blocks"
                value={formData.blocks_per_panel ?? ""}
                onChange={(e) => setFormData({ ...formData, blocks_per_panel: e.target.value as any })}
                className="app-input"
              />
            </div>

            <div>
              <label className="app-label">Broken Blocks (Optional)</label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="0 (Optional)"
                value={formData.broken_blocks ?? ""}
                onChange={(e) => setFormData({ ...formData, broken_blocks: e.target.value as any })}
                className="app-input"
              />
            </div>
          </div>

          {/* Real-time Calculation Preview Card */}
          <div className="app-card p-3.5 bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-muted-foreground uppercase">
              <span>Calculated Panels: {livePanels.toLocaleString()}</span>
              <span>Gross Blocks: {liveTotalBlocks.toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-primary/20">
              <span className="text-sm font-bold text-foreground">Good Blocks Output:</span>
              <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                {liveGoodBlocks.toLocaleString()} Blocks
              </span>
            </div>
          </div>

          <div>
            <label className="app-label">Production Notes</label>
            <input
              type="text"
              placeholder="e.g. Good compaction, standard aggregate mix"
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="app-input"
            />
          </div>

          {formError && (
            <div className="rounded-xl bg-red-100 dark:bg-red-950/80 p-3 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-300">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
            <Button type="button" variant="outline" onClick={handleClose}>
              Cancel
            </Button>
            <Button type="submit">
              {editingRecord ? "Update Record" : "Confirm & Cast Blocks"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
