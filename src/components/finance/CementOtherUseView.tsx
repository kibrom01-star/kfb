import React, { useState, useMemo, useEffect } from "react";
import { useData } from "../../context/DataContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { EmptyState } from "../common/EmptyState";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatNumber, formatDate, todayISO } from "../../lib/format";
import { notifyError } from "../../lib/notify";
import type { CementOtherUse } from "../../types";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { sortByDateOrder, type DateSortOrder } from "../../lib/dateSort";

const PURPOSES = [
  "Maintenance / Foundation",
  "Test Blocks",
  "Damaged / Spoiled",
  "Site Construction",
  "Donation",
  "Other",
] as const;

export function CementOtherUseView() {
  const {
    cementOtherUses,
    addCementOtherUse,
    deleteCementOtherUse,
    cementStockBags,
    getCementStock,
    machines,
  } = useData();
  const initialCementDraft = useMemo(() => loadDraft<any>("cement_other_use"), []);
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialCementDraft?.isOpen));
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialCementDraft?.isOpen));
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  const [formData, setFormData] = useState<{
    date: string;
    machine_id: string;
    quantity_bags: number;
    purpose: CementOtherUse["purpose"] | "";
    responsible_person: string;
    notes: string;
  }>(() =>
    initialCementDraft?.data?.formData || {
      date: todayISO(),
      machine_id: "",
      quantity_bags: "" as unknown as number,
      purpose: "",
      responsible_person: "",
      notes: "",
    }
  );

  useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("cement_other_use");
        if (d?.isOpen && d.data?.formData) {
          setFormData(d.data.formData);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [modalOpen]);

  useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "cement_other_use",
      { formData },
      {
        isOpen: true,
        summary: formData.responsible_person?.trim() || formData.purpose || "Draft",
      }
    );
  }, [modalOpen, formData]);

  const closeCementModal = () => {
    setModalOpen(false);
    setDraftRecovered(false);
    clearDraft("cement_other_use");
  };

  const getMachineLabel = (machineId?: string) => {
    if (!machineId) return machines[0]?.code || "M1";
    const found = machines.find((m) => m.id === machineId);
    if (found) return found.code;
    if (machineId === "m-1") return "M1";
    if (machineId === "m-2") return "M2";
    if (machineId === "m-3") return "M3";
    return machines[0]?.code || "M1";
  };

  const handleOpenAdd = () => {
    setDraftRecovered(false);
    setFormData({
      date: todayISO(),
      machine_id: "",
      quantity_bags: "" as unknown as number,
      purpose: "",
      responsible_person: "",
      notes: "",
    });
    setModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.machine_id) {
      notifyError("Please select a Machine Line.");
      return;
    }
    if (!formData.purpose) {
      notifyError("Please select a Purpose / Allocation.");
      return;
    }
    if (Number(formData.quantity_bags) <= 0 || !formData.responsible_person.trim()) return;

    if (Number(formData.quantity_bags) > cementStockBags) {
      notifyError(`Cannot deduct more cement than available stock (${cementStockBags} bags).`);
      return;
    }

    const ok = addCementOtherUse({
      date: formData.date,
      machine_id: formData.machine_id,
      quantity_bags: Number(formData.quantity_bags),
      purpose: formData.purpose,
      responsible_person: formData.responsible_person,
      notes: formData.notes,
    });
    if (ok) closeCementModal();
  };

  const totalOtherBags = cementOtherUses.reduce((acc: number, u: CementOtherUse) => acc + u.quantity_bags, 0);

  const sortedUses = useMemo(
    () => sortByDateOrder(cementOtherUses, (u) => u.date, dateSortOrder, (u) => u.created_at),
    [cementOtherUses, dateSortOrder]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cement Auxiliary & Other Usage"
        subtitle="Record non-production cement consumption for yard civil works, test mixes, mortar, and site maintenance"
        actions={
          <Button onClick={handleOpenAdd}>
            + Record Non-Production Use
          </Button>
        }
      />

      {/* Summary KPI Card */}
      <div className="app-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Total Auxiliary Cement Consumed
          </p>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
            {formatNumber(totalOtherBags)} Bags
          </p>
        </div>
        <div
          className={`grid gap-2 text-center ${
            machines.length >= 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {machines.map((m, idx) => (
            <div key={m.id} className="app-card p-2.5">
              <p
                className={`text-[10px] uppercase font-bold ${
                  idx === 0
                    ? "text-blue-600 dark:text-blue-400"
                    : idx === 1
                    ? "text-indigo-600 dark:text-indigo-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {m.code} Stock
              </p>
              <p className="text-sm font-black text-foreground tabular-nums">
                {getCementStock(m.id)} Bags
              </p>
            </div>
          ))}
        </div>
      </div>

      {cementOtherUses.length === 0 ? (
        <EmptyState
          title="No Auxiliary Uses Logged"
          description="Log cement bags used for site repairs, block lab quality tests, or shed construction."
          action={
            <Button onClick={handleOpenAdd}>
              + Log Auxiliary Usage
            </Button>
          }
        />
      ) : (
        <div className="app-card overflow-hidden">
          <div className="p-3.5 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-foreground">
              Auxiliary Cement Usage History ({sortedUses.length})
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Date:</span>
              <select
                value={dateSortOrder}
                onChange={(e) => setDateSortOrder(e.target.value as DateSortOrder)}
                className="app-input h-8 text-xs w-36"
              >
                <option value="desc">Newest First</option>
                <option value="asc">Oldest First</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-slate-50/50 dark:bg-white/5 text-xs uppercase text-muted-foreground font-semibold">
                  <th className="px-3 py-2.5 text-left">Date</th>
                  <th className="px-3 py-2.5 text-left">Machine</th>
                  <th className="px-3 py-2.5 text-left">Purpose</th>
                  <th className="px-3 py-2.5 text-left">Responsible Person</th>
                  <th className="px-3 py-2.5 text-right font-bold">Quantity Deducted</th>
                  <th className="px-3 py-2.5 text-left">Notes</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {sortedUses.map((u: CementOtherUse) => {
                  const loc = getMachineLabel(u.machine_id);
                  return (
                    <tr key={u.id} className="hover:bg-white/40 dark:hover:bg-white/5 transition">
                      <td className="px-3 py-3 whitespace-nowrap text-xs text-muted-foreground">{formatDate(u.date)}</td>
                      <td className="px-3 py-3 whitespace-nowrap text-xs">
                        <span className="inline-flex items-center rounded bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[10px] font-bold">
                          {loc}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-semibold text-foreground whitespace-nowrap">
                        <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-xs">
                          {u.purpose}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs font-bold text-foreground">{u.responsible_person}</td>
                      <td className="px-3 py-3 text-right font-black tabular-nums text-amber-600">
                        {u.quantity_bags} Bags
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{u.notes || "-"}</td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteId(u.id)}
                          className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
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
        </div>
      )}

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-300">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-black text-foreground">
                  Record Auxiliary Cement Usage
                </h3>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                </span>
              </div>
              <button
                type="button"
                onClick={closeCementModal}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="app-label">
                  Deduct From Machine Stock ({machines.map((m) => m.code).join(", ")})
                </label>
                <div
                  className={`grid gap-2 ${
                    machines.length >= 3 ? "grid-cols-3" : "grid-cols-2"
                  }`}
                >
                  {machines.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setFormData({ ...formData, machine_id: m.id })}
                      className={`py-2 px-2 rounded text-xs font-bold border flex items-center justify-center cursor-pointer ${
                        formData.machine_id === m.id
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-white text-foreground border-border"
                      }`}
                    >
                      <span>
                        {m.code} ({getCementStock(m.id)})
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Date</label>
                  <input
                    type="date"
                    required
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Bags Used (Max: {cementStockBags})</label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    max={cementStockBags}
                    required
                    placeholder="Qty"
                    value={formData.quantity_bags ?? ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        quantity_bags: e.target.value as any,
                      })
                    }
                    className="app-input font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Purpose / Allocation *</label>
                <select
                  required
                  value={formData.purpose}
                  onChange={(e) => setFormData({ ...formData, purpose: e.target.value as CementOtherUse["purpose"] | "" })}
                  className="app-input"
                >
                  <option value="">-- Select Purpose --</option>
                  {PURPOSES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="app-label">Responsible Person / Foreman</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Foreman Kassahun"
                  value={formData.responsible_person}
                  onChange={(e) => setFormData({ ...formData, responsible_person: e.target.value })}
                  className="app-input"
                />
              </div>

              <div>
                <label className="app-label">Notes / Details</label>
                <input
                  type="text"
                  placeholder="e.g. Repairing curing bay concrete floor"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="app-input"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button type="button" variant="outline" onClick={closeCementModal}>
                  Cancel
                </Button>
                <Button type="submit">Deduct from Stock</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Reverse Cement Deduction?"
        description="Deleting this usage log will restore the deducted cement bags back into your warehouse cement stock."
        confirmLabel="Delete & Return Bags"
        onConfirm={() => {
          if (deleteId) {
            deleteCementOtherUse(deleteId);
            setDeleteId(null);
          }
        }}
      />
    </div>
  );
}
