import React, { useEffect, useMemo, useState } from "react";
import { HandCoins } from "lucide-react";
import { useData } from "../../context/DataContext";
import type { Customer, PaymentMethod, SaleRecord } from "../../types";
import { Button } from "../common/Button";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import {
  formatCurrency,
  formatDate,
  normalizeEntityKey,
  todayISO,
} from "../../lib/format";
import { getNextReceiptCode } from "../../lib/receiptOrder";
import { compareByDate } from "../../lib/dateSort";

export interface QuickPaymentModalProps {
  open: boolean;
  onClose: () => void;
  initialCustomer?: Customer | null;
  initialSale?: SaleRecord | null;
}

export function QuickPaymentModal({
  open,
  onClose,
  initialCustomer = null,
  initialSale = null,
}: QuickPaymentModalProps) {
  const {
    customers = [],
    sales = [],
    payments = [],
    getCustomerStats,
    getSalePaymentSummary,
    recordCustomerAccountPayment,
    addPaymentToSale,
  } = useData();

  const [customerId, setCustomerId] = useState<string>("");
  const [targetSaleId, setTargetSaleId] = useState<string>("account");
  const [recNo, setRecNo] = useState<string>("");
  const [date, setDate] = useState<string>(todayISO());
  const [amount, setAmount] = useState<number | "">("");
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [note, setNote] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const customersWithStats = useMemo(() => {
    return customers
      .map((c) => ({
        customer: c,
        stats: getCustomerStats(c.id),
      }))
      .sort((a, b) => {
        if (b.stats.balance !== a.stats.balance) {
          return b.stats.balance - a.stats.balance;
        }
        return a.customer.name.localeCompare(b.customer.name);
      });
  }, [customers, getCustomerStats]);

  // Initialize form whenever modal opens or initial target changes
  useEffect(() => {
    if (!open) return;

    let resolvedCustomerId = initialCustomer?.id || "";
    if (!resolvedCustomerId && initialSale) {
      if (initialSale.customer_id) {
        resolvedCustomerId = initialSale.customer_id;
      } else if (initialSale.customer_name) {
        const key = normalizeEntityKey(initialSale.customer_name);
        const match = customers.find((c) => normalizeEntityKey(c.name) === key);
        if (match) resolvedCustomerId = match.id;
      }
    }

    setCustomerId(resolvedCustomerId);
    setRecNo(getNextReceiptCode(payments));
    setDate(todayISO());
    setMethod("");
    setError(null);

    if (initialSale) {
      const sum = getSalePaymentSummary(initialSale.id);
      setTargetSaleId(initialSale.id);
      setAmount(sum.balance > 0 ? Math.round(sum.balance * 100) / 100 : "");
      setNote(`Payment for ${initialSale.invoice_no}`);
    } else if (resolvedCustomerId) {
      const bal = getCustomerStats(resolvedCustomerId).balance;
      setTargetSaleId("account");
      setAmount(bal > 0 ? Math.round(bal * 100) / 100 : "");
      setNote("");
    } else {
      setTargetSaleId("account");
      setAmount("");
      setNote("");
    }
  }, [open, initialCustomer, initialSale]);

  const selectedCustomer = useMemo(() => {
    return customersWithStats.find((entry) => entry.customer.id === customerId) || null;
  }, [customersWithStats, customerId]);

  const unpaidCustomerSales = useMemo(() => {
    const matchedSales = new Map<string, SaleRecord>();

    if (initialSale && (!customerId || initialSale.customer_id === customerId)) {
      matchedSales.set(initialSale.id, initialSale);
    }

    if (customerId) {
      const custNameKey = selectedCustomer
        ? normalizeEntityKey(selectedCustomer.customer.name)
        : "";
      for (const s of sales) {
        const sameId = s.customer_id === customerId;
        const sameName =
          !s.customer_id && custNameKey && normalizeEntityKey(s.customer_name) === custNameKey;
        if (!sameId && !sameName) continue;
        const sum = getSalePaymentSummary(s.id);
        if (sum.balance > 0.01) {
          matchedSales.set(s.id, s);
        }
      }
    }

    return Array.from(matchedSales.values())
      .map((s) => ({
        sale: s,
        summary: getSalePaymentSummary(s.id),
      }))
      .sort((a, b) =>
        compareByDate(a.sale.date, b.sale.date, "asc", a.sale.created_at, b.sale.created_at)
      );
  }, [customerId, selectedCustomer, sales, initialSale, getSalePaymentSummary]);

  const targetedSaleEntry = useMemo(() => {
    if (targetSaleId === "account") return null;
    return unpaidCustomerSales.find((entry) => entry.sale.id === targetSaleId) || null;
  }, [targetSaleId, unpaidCustomerSales]);

  const quickFillBalance = useMemo(() => {
    if (targetedSaleEntry) {
      return Math.max(0, Math.round(targetedSaleEntry.summary.balance * 100) / 100);
    }
    if (selectedCustomer) {
      return Math.max(0, Math.round(selectedCustomer.stats.balance * 100) / 100);
    }
    return 0;
  }, [targetedSaleEntry, selectedCustomer]);

  if (!open) return null;

  const handleCustomerChange = (nextCustId: string) => {
    setCustomerId(nextCustId);
    setTargetSaleId("account");
    setError(null);
    if (!nextCustId) {
      setAmount("");
      return;
    }
    const nextBal = getCustomerStats(nextCustId).balance;
    setAmount(nextBal > 0 ? Math.round(nextBal * 100) / 100 : "");
    setNote("");
  };

  const handleTargetSaleChange = (nextTarget: string) => {
    setTargetSaleId(nextTarget);
    setError(null);
    if (nextTarget === "account") {
      if (selectedCustomer && selectedCustomer.stats.balance > 0) {
        setAmount(Math.round(selectedCustomer.stats.balance * 100) / 100);
      }
      if (note.startsWith("Payment for ")) {
        setNote("");
      }
      return;
    }
    const match = unpaidCustomerSales.find((e) => e.sale.id === nextTarget);
    if (match) {
      setAmount(match.summary.balance > 0 ? Math.round(match.summary.balance * 100) / 100 : "");
      setNote(`Payment for ${match.sale.invoice_no}`);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!targetedSaleEntry && !customerId) {
      setError("Please select a customer account.");
      return;
    }
    if (!recNo.trim()) {
      setError("Please enter a receipt number (REC #).");
      return;
    }
    const numericAmount = Number(amount);
    if (!numericAmount || numericAmount <= 0) {
      setError("Please enter a payment amount greater than 0.");
      return;
    }
    if (!method) {
      setError("Please select Cash or a Bank Transfer account.");
      return;
    }

    const ok = targetedSaleEntry
      ? addPaymentToSale(
          targetedSaleEntry.sale.id,
          numericAmount,
          method,
          recNo.trim().toUpperCase(),
          date,
          note.trim()
        )
      : recordCustomerAccountPayment(
          customerId,
          numericAmount,
          method,
          date,
          note.trim(),
          recNo.trim().toUpperCase()
        );

    if (ok) {
      onClose();
    }
  };

  const displayName =
    selectedCustomer?.customer.name ||
    initialSale?.customer_name ||
    "Select Customer";

  return (
    <div
      className="fixed inset-0 z-[75] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs print:hidden"
      onClick={onClose}
    >
      <div
        className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-2xl p-5 sm:p-6 pb-8 sm:pb-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Collect customer payment"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-900/10 dark:border-white/12">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/15 dark:bg-emerald-500/20 border border-emerald-600/25 dark:border-emerald-400/30 flex items-center justify-center shrink-0">
              <HandCoins className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block">
                {targetedSaleEntry
                  ? `Invoice ${targetedSaleEntry.sale.invoice_no} Settlement`
                  : "Quick Payment Collection"}
              </span>
              <h3 className="text-base font-black text-slate-900 dark:text-slate-100 truncate">
                {customerId || initialSale ? `Collect from ${displayName}` : "Collect Customer Payment"}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-white/15 bg-white/70 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 cursor-pointer shrink-0"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {error && (
            <div className="p-2.5 rounded-xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300 font-bold">
              {error}
            </div>
          )}

          {/* Customer Selector (hidden only if walk-in sale has no customer profile) */}
          {(!initialSale || customerId || customers.length > 0) && (
            <div>
              <label className="app-label">Customer Account {targetedSaleEntry ? "(Optional)" : "*"}</label>
              <select
                required={!targetedSaleEntry}
                value={customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
                disabled={Boolean(initialCustomer)}
                className="app-input font-bold"
              >
                <option value="">-- Select Customer --</option>
                {customersWithStats.map(({ customer: c, stats }) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {stats.balance > 0.01
                      ? ` — Due: ${formatCurrency(stats.balance)}`
                      : " — Settled"}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Live Outstanding Summary */}
          {(selectedCustomer || targetedSaleEntry) && (
            <div className="glass-inset p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {targetedSaleEntry
                    ? `Invoice ${targetedSaleEntry.sale.invoice_no} Balance Due`
                    : "Customer Total Balance Due"}
                </p>
                {targetedSaleEntry && selectedCustomer && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    Total customer balance: {formatCurrency(selectedCustomer.stats.balance)}
                  </p>
                )}
              </div>
              <span
                className={`font-mono font-black text-sm tabular-nums shrink-0 ${
                  quickFillBalance > 0.01
                    ? "text-rose-700 dark:text-rose-400"
                    : "text-emerald-700 dark:text-emerald-400"
                }`}
              >
                {quickFillBalance > 0.01 ? formatCurrency(quickFillBalance) : "Settled"}
              </span>
            </div>
          )}

          {/* Optional Target Invoice Selector when customer has open invoices */}
          {unpaidCustomerSales.length > 0 && (
            <div>
              <label className="app-label">Apply Payment To</label>
              <select
                value={targetSaleId}
                onChange={(e) => handleTargetSaleChange(e.target.value)}
                className="app-input font-semibold"
              >
                {customerId && (
                  <option value="account">
                    General Account Payment (Oldest Invoice First · FIFO)
                  </option>
                )}
                {unpaidCustomerSales.map(({ sale: s, summary }) => (
                  <option key={s.id} value={s.id}>
                    {s.invoice_no} ({formatDate(s.date)}) — Due {formatCurrency(summary.balance)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="app-label">REC # (Receipt No.) *</label>
              <input
                type="text"
                required
                placeholder="REC-001"
                value={recNo}
                onChange={(e) => setRecNo(e.target.value.toUpperCase())}
                className="app-input font-mono font-bold uppercase"
              />
            </div>

            <div>
              <EthiopianDateInput
                label="Payment Date"
                required
                compact
                value={date}
                onChange={setDate}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="app-label mb-0">Amount Collected (ETB) *</label>
              {quickFillBalance > 0.01 && (
                <button
                  type="button"
                  onClick={() => setAmount(quickFillBalance)}
                  className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer tabular-nums"
                >
                  Fill Balance ({formatCurrency(quickFillBalance)})
                </button>
              )}
            </div>
            <input
              type="number"
              min="1"
              step="any"
              required
              placeholder="e.g. 10000"
              value={amount}
              onChange={(e) => setAmount(e.target.value === "" ? "" : Number(e.target.value))}
              className="app-input font-mono font-bold text-base tabular-nums"
            />
          </div>

          <div>
            <label className="app-label">Payment Method *</label>
            <PaymentMethodSelect
              required
              value={method}
              onChange={(m) => setMethod(m)}
              depositAmount={Number(amount) || 0}
              className="app-input font-bold"
            />
          </div>

          <div>
            <label className="app-label">Note / Bank Reference (Optional)</label>
            <input
              type="text"
              placeholder="e.g. CBE transfer ref or cash receipt note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="app-input"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-900/10 dark:border-white/12">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700"
            >
              Confirm &amp; Collect Payment
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
