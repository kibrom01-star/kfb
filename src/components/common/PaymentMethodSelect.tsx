import React, { useMemo } from "react";
import { useData } from "../../context/DataContext";
import {
  formatBankAccountLabel,
  getConfiguredBankAccounts,
  isBankPaymentMethod,
  isCashPaymentMethod,
  isUnassignedTransferAccount,
  matchPaymentMethodToBankAccount,
  PENDING_UNASSIGNED_TRANSFER_LABEL,
  UNASSIGNED_TRANSFER_BANK_ID,
} from "../../lib/bankAccounts";
import { buildBankStatementReport } from "../../lib/bankStatement";
import { formatCurrency, useAmountsHidden } from "../../lib/format";

interface PaymentMethodSelectProps {
  value: string;
  onChange: (value: string) => void;
  includeCash?: boolean;
  cashLabel?: string;
  required?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  showBalance?: boolean;
  paymentAmount?: number;
  depositAmount?: number;
}

export function PaymentMethodSelect({
  value,
  onChange,
  includeCash = true,
  cashLabel = "Cash",
  required = true,
  placeholder = "Select payment method...",
  className = "",
  id,
  disabled = false,
  showBalance = true,
  paymentAmount,
  depositAmount,
}: PaymentMethodSelectProps) {
  const amountsHidden = useAmountsHidden();
  const {
    company,
    payments = [],
    sales = [],
    expenses = [],
    labourPayments = [],
    supplierPayments = [],
    materialPurchases = [],
    pumicePurchases = [],
    manualVatSales = [],
    vatPurchases = [],
    taxSettlements = [],
    internalTransfers = [],
  } = useData();

  const bankAccounts = useMemo(() => getConfiguredBankAccounts(company), [company]);

  const bankBalanceMap = useMemo(() => {
    if (!showBalance) return new Map<string, number>();
    const report = buildBankStatementReport({
      bankAccounts,
      payments,
      sales,
      expenses,
      labourPayments,
      supplierPayments,
      materialPurchases,
      pumicePurchases,
      manualVatSales,
      vatPurchases,
      taxSettlements,
      internalTransfers,
      excludedEntryIds: company?.hidden_bank_statement_ids,
    });
    const map = new Map<string, number>();
    for (const summary of report.summaries) {
      map.set(summary.bank_id, summary.closing_balance);
    }
    return map;
  }, [
    showBalance,
    bankAccounts,
    payments,
    sales,
    expenses,
    labourPayments,
    supplierPayments,
    materialPurchases,
    pumicePurchases,
    manualVatSales,
    vatPurchases,
    taxSettlements,
    internalTransfers,
    company?.hidden_bank_statement_ids,
  ]);

  const unassignedBalance = bankBalanceMap.get(UNASSIGNED_TRANSFER_BANK_ID) ?? 0;

  const bankOptionValues = useMemo(
    () =>
      bankAccounts.map((bank) => {
        const balance =
          bankBalanceMap.get(bank.id) ?? (Number(bank.opening_balance) || 0);
        const baseLabel = bank.account_holder
          ? `${formatBankAccountLabel(bank)} (${bank.account_holder})`
          : formatBankAccountLabel(bank);
        return {
          id: bank.id,
          value: formatBankAccountLabel(bank),
          balance,
          label: showBalance
            ? `${baseLabel} — Bal: ${formatCurrency(balance, company?.currency)}`
            : baseLabel,
        };
      }),
    [bankAccounts, bankBalanceMap, showBalance, company?.currency, amountsHidden]
  );

  const trimmedVal = String(value || "").trim();
  const matchesExistingOption =
    !trimmedVal ||
    (includeCash && isCashPaymentMethod(trimmedVal)) ||
    bankOptionValues.some((opt) => opt.value === trimmedVal) ||
    trimmedVal === PENDING_UNASSIGNED_TRANSFER_LABEL ||
    (bankOptionValues.length === 0 && trimmedVal === "Transfer");

  const selectedBankBalance = useMemo(() => {
    if (!showBalance || !trimmedVal || !isBankPaymentMethod(trimmedVal)) return null;
    if (isUnassignedTransferAccount(trimmedVal)) {
      return bankBalanceMap.get(UNASSIGNED_TRANSFER_BANK_ID) ?? 0;
    }
    const matched = matchPaymentMethodToBankAccount(trimmedVal, bankAccounts);
    if (matched) {
      return bankBalanceMap.get(matched.id) ?? (Number(matched.opening_balance) || 0);
    }
    if (bankBalanceMap.has(UNASSIGNED_TRANSFER_BANK_ID)) {
      return bankBalanceMap.get(UNASSIGNED_TRANSFER_BANK_ID) ?? 0;
    }
    return null;
  }, [showBalance, trimmedVal, bankAccounts, bankBalanceMap]);

  const outflowAmt = Math.max(0, Number(paymentAmount) || 0);
  const inflowAmt = Math.max(0, Number(depositAmount) || 0);
  const afterOutflow =
    selectedBankBalance !== null && outflowAmt > 0
      ? Math.round((selectedBankBalance - outflowAmt) * 100) / 100
      : null;
  const afterInflow =
    selectedBankBalance !== null && inflowAmt > 0
      ? Math.round((selectedBankBalance + inflowAmt) * 100) / 100
      : null;

  return (
    <div className="min-w-0">
      <select
        id={id}
        required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={className}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {includeCash ? <option value="Cash">{cashLabel}</option> : null}
        {bankOptionValues.length > 0 ? (
          bankOptionValues.map((opt) => (
            <option key={opt.id} value={opt.value}>
              {opt.label}
            </option>
          ))
        ) : (
          <option value="Transfer">Bank Transfer (Add banks in Settings)</option>
        )}
        <option value={PENDING_UNASSIGNED_TRANSFER_LABEL}>
          {showBalance
            ? `${PENDING_UNASSIGNED_TRANSFER_LABEL} (Assign Bank Later) — Bal: ${formatCurrency(
                unassignedBalance,
                company?.currency
              )}`
            : `${PENDING_UNASSIGNED_TRANSFER_LABEL} (Assign Bank Later)`}
        </option>
        {!matchesExistingOption && (
          <option value={trimmedVal}>
            {trimmedVal.toLowerCase() === "transfer"
              ? "Legacy Bank Transfer (Transfer)"
              : trimmedVal}
          </option>
        )}
      </select>

      {showBalance && selectedBankBalance !== null && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] leading-tight">
          <span className="font-semibold text-muted-foreground">
            {trimmedVal === "Transfer" ||
            (!matchPaymentMethodToBankAccount(trimmedVal, bankAccounts) &&
              bankBalanceMap.has(UNASSIGNED_TRANSFER_BANK_ID))
              ? "Unassigned Bank Bal: "
              : "Bank Balance: "}
            <span
              className={`font-mono font-black tabular-nums ${
                selectedBankBalance < 0 ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {formatCurrency(selectedBankBalance, company?.currency)}
            </span>
            {selectedBankBalance < 0 && (
              <span className="ml-1 inline-block px-1 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                Out of Balance
              </span>
            )}
          </span>

          {afterOutflow !== null && (
            <span
              className={`font-mono font-bold tabular-nums ${
                afterOutflow < 0 ? "text-rose-700" : "text-slate-600"
              }`}
            >
              {afterOutflow < 0
                ? `After payment: ${formatCurrency(afterOutflow, company?.currency)} (Short ${formatCurrency(Math.abs(afterOutflow), company?.currency)})`
                : `After payment: ${formatCurrency(afterOutflow, company?.currency)}`}
            </span>
          )}

          {afterInflow !== null && (
            <span className="font-mono font-bold tabular-nums text-emerald-700">
              After return: {formatCurrency(afterInflow, company?.currency)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
