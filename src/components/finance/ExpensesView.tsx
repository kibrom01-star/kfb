import React, { useState, useMemo } from "react";
import { useData } from "../../context/DataContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { Pagination } from "../common/Pagination";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { EXPENSE_TYPES } from "../../lib/constants";
import { formatCurrency, formatDate, todayISO, canonicalizeEntityName } from "../../lib/format";
import type { ExpenseRecord, PaymentMethod } from "../../types";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";

export function ExpensesView() {
  const { expenses, addExpense, updateExpense, deleteExpense } = useData();
  const initialDraft = useMemo(() => loadDraft<any>("expense_form"), []);
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialDraft?.isOpen));
  const [editingId, setEditingId] = useState<string | null>(() => initialDraft?.data?.editingId ?? null);
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialDraft?.isOpen));
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  const [formData, setFormData] = useState<{
    date: string;
    expense_type: ExpenseRecord["expense_type"] | "";
    title: string;
    price: number;
    paid_to: string;
    payment_method: PaymentMethod | "";
    receipt_no: string;
    notes: string;
  }>(
    () =>
      initialDraft?.data?.formData || {
        date: todayISO(),
        expense_type: "",
        title: "",
        price: "" as unknown as number,
        paid_to: "",
        payment_method: "",
        receipt_no: "",
        notes: "",
      }
  );

  React.useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("expense_form");
        if (d?.isOpen && d.data?.formData) {
          setEditingId(d.data.editingId ?? null);
          setFormData(d.data.formData);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [modalOpen]);

  React.useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "expense_form",
      { editingId, formData },
      {
        isOpen: true,
        summary: formData.title.trim() || formData.paid_to.trim() || "Draft",
      }
    );
  }, [modalOpen, editingId, formData]);

  const closeExpenseModal = () => {
    setModalOpen(false);
    setEditingId(null);
    setDraftRecovered(false);
    clearDraft("expense_form");
  };

  const handleOpenAdd = () => {
    setEditingId(null);
    setFormData({
      date: todayISO(),
      expense_type: "",
      title: "",
      price: "" as unknown as number,
      paid_to: "",
      payment_method: "",
      receipt_no: "",
      notes: "",
    });
    setDraftRecovered(false);
    setModalOpen(true);
  };

  const handleOpenEdit = (expense: ExpenseRecord) => {
    setEditingId(expense.id);
    setFormData({
      date: expense.date || todayISO(),
      expense_type: expense.expense_type || "",
      title: expense.title || "",
      price: expense.price,
      paid_to: expense.paid_to || "",
      payment_method: expense.payment_method || "",
      receipt_no: expense.receipt_no || "",
      notes: expense.notes || "",
    });
    setDraftRecovered(false);
    setModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.expense_type || !formData.payment_method) return;
    const priceVal = Number(formData.price) || 0;
    if (priceVal <= 0) return;

    const rawPayee = (formData.paid_to || "").trim();
    const canonicalPayee = rawPayee
      ? canonicalizeEntityName(
          rawPayee,
          expenses.map((ex) => ex.paid_to)
        )
      : formData.expense_type;

    const payload = {
      date: formData.date,
      expense_type: formData.expense_type,
      title: formData.title.trim() || formData.expense_type,
      price: priceVal,
      paid_to: canonicalPayee,
      payment_method: formData.payment_method,
      receipt_no: formData.receipt_no,
      notes: formData.notes,
    };

    const ok = editingId ? updateExpense(editingId, payload) : addExpense(payload);
    if (ok) {
      closeExpenseModal();
    }
  };

  const filtered = useMemo(() => {
    return expenses
      .filter((e) => {
        if (categoryFilter !== "all" && e.expense_type !== categoryFilter) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const mCat = e.expense_type.toLowerCase().includes(q);
          const mTitle = (e.title || "").toLowerCase().includes(q);
          const mRec = e.paid_to.toLowerCase().includes(q);
          const mNote = (e.notes || "").toLowerCase().includes(q);
          const mDate = e.date.includes(q);
          if (!mCat && !mTitle && !mRec && !mNote && !mDate) return false;
        }
        return true;
      })
      .sort((a, b) => compareByDate(a.date, b.date, dateSortOrder, a.created_at, b.created_at));
  }, [expenses, categoryFilter, search, dateSortOrder]);

  const totalExpenseAmount = filtered.reduce((acc, e) => acc + e.price, 0);

  // Pagination for high-performance rendering on lower-spec PCs
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;

  React.useEffect(() => {
    setCurrentPage(1);
  }, [search, categoryFilter, dateSortOrder]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginatedExpenses = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Operating Expenses (OPEX)"
        actions={
          <Button onClick={handleOpenAdd}>
            + Record Expense
          </Button>
        }
      />

      {/* Filter and Search Bar */}
      <div className="app-card p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:w-80">
          <input
            type="text"
            placeholder="Search recipient, category, memo..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="app-input h-9 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <span className="text-xs font-semibold text-muted-foreground">Category:</span>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="app-input h-9 text-xs w-full sm:w-48"
          >
            <option value="all">All Expense Categories</option>
            {EXPENSE_TYPES.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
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

      {filtered.length === 0 ? (
        <EmptyState
          title="No Expense Vouchers Found"
          description="Record daily factory overheads like diesel, hydraulic oil, and utilities to maintain true operational margin visibility."
          action={
            <Button onClick={handleOpenAdd}>
              + Record Expense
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
                    <th className="px-3 py-2.5 text-left">Date</th>
                    <th className="px-3 py-2.5 text-left">Category</th>
                    <th className="px-3 py-2.5 text-left">Description / Title</th>
                    <th className="px-3 py-2.5 text-left">Payee / Recipient</th>
                    <th className="px-3 py-2.5 text-left">Method & Ref</th>
                    <th className="px-3 py-2.5 text-right font-bold text-foreground">Amount</th>
                    <th className="px-3 py-2.5 text-left">Notes</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {paginatedExpenses.map((e) => (
                    <tr key={e.id} className="hover:bg-white/40 dark:hover:bg-white/5 transition">
                      <td className="px-3 py-3 whitespace-nowrap text-xs text-muted-foreground">{formatDate(e.date)}</td>
                      <td className="px-3 py-3 whitespace-nowrap font-bold text-foreground">
                        <span className="rounded-full bg-slate-100 dark:bg-white/10 px-2.5 py-0.5 text-xs">
                          {e.expense_type}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-semibold text-foreground whitespace-nowrap">{e.title}</td>
                      <td className="px-3 py-3 font-medium text-foreground whitespace-nowrap">{e.paid_to}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        <span className="font-semibold text-foreground">{e.payment_method}</span>
                        {e.receipt_no && <span className="block text-[10px] font-mono">{e.receipt_no}</span>}
                        {e.linked_vat_purchase_id && (
                          <span className="block text-[10px] font-semibold text-amber-700">
                            From VAT Purchase
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-black text-foreground">
                        {formatCurrency(e.price)}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{e.notes || "-"}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(e)}
                            className="px-2 py-0.5 rounded border border-border text-foreground hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-bold cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(e.id)}
                            className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-primary/20 bg-primary/5 font-bold">
                    <td className="px-3 py-2.5" colSpan={5}>
                      Total Expenses ({filtered.length} items)
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-base text-foreground">
                      {formatCurrency(totalExpenseAmount)}
                    </td>
                    <td className="px-3 py-2.5" colSpan={2}></td>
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
          <div className="space-y-3 lg:hidden">
            {paginatedExpenses.map((e) => (
              <div key={e.id} className="app-card p-4 space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="rounded-full bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[10px] font-bold text-foreground">
                      {e.expense_type}
                    </span>
                    <p className="font-bold text-foreground mt-1">{e.title || e.paid_to}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(e.date)} • {e.paid_to} • {e.payment_method}
                      {e.linked_vat_purchase_id ? " • From VAT Purchase" : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-black text-foreground tabular-nums">{formatCurrency(e.price)}</p>
                    <div className="mt-1 inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(e)}
                        className="px-2 py-0.5 rounded border border-border text-foreground hover:bg-slate-100 dark:hover:bg-white/10 text-xs font-bold cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteId(e.id)}
                        className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
                {e.notes && <p className="text-xs text-muted-foreground italic pt-1 border-t border-white/20 dark:border-white/10">{e.notes}</p>}
              </div>
            ))}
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

      {/* Add Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-black text-foreground">
                  {editingId ? "Edit Factory Expense" : "Record Factory Expense"}
                </h3>
                <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                  {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                </span>
              </div>
              <button
                type="button"
                onClick={closeExpenseModal}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <EthiopianDateInput
                  label="Expense Date"
                  required
                  value={formData.date}
                  onChange={(d) => setFormData({ ...formData, date: d })}
                />
                <div>
                  <label className="app-label">Category *</label>
                  <select
                    required
                    value={formData.expense_type}
                    onChange={(e) => setFormData({ ...formData, expense_type: e.target.value as any })}
                    className="app-input"
                  >
                    <option value="">-- Select Category --</option>
                    {EXPENSE_TYPES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="app-label">Expense Title / Item (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. 50L Diesel fuel for standby generator"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="app-input"
                />
              </div>

              <div>
                <label className="app-label">Payee / Recipient (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Electric Utility Corp, Gas Station, Mechanic"
                  value={formData.paid_to}
                  onChange={(e) => setFormData({ ...formData, paid_to: e.target.value })}
                  className="app-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Amount (ETB)</label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    placeholder="Amount in ETB"
                    value={formData.price ?? ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        price: e.target.value as any,
                      })
                    }
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Payment Method *</label>
                  <PaymentMethodSelect
                    required
                    value={formData.payment_method}
                    paymentAmount={Number(formData.price) || 0}
                    onChange={(method) => setFormData({ ...formData, payment_method: method })}
                    className="app-input font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Voucher / Receipt #</label>
                <input
                  type="text"
                  placeholder="e.g. RCPT-4402"
                  value={formData.receipt_no}
                  onChange={(e) => setFormData({ ...formData, receipt_no: e.target.value })}
                  className="app-input text-xs font-mono"
                />
              </div>

              <div>
                <label className="app-label">Additional Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Approved shift expenditure"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="app-input text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button type="button" variant="outline" onClick={closeExpenseModal}>
                  Cancel
                </Button>
                <Button type="submit">{editingId ? "Update Expense" : "Save Expense"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Expense Record?"
        description="Are you sure you want to remove this expense entry?"
        onConfirm={() => {
          if (deleteId) {
            deleteExpense(deleteId);
            setDeleteId(null);
          }
        }}
      />
    </div>
  );
}
