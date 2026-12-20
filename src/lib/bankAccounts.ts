import type { BankAccount, CompanySettings, PaymentMethod } from "../types";

export const UNASSIGNED_TRANSFER_BANK_ID = "__unassigned_transfer__";
export const UNASSIGNED_TRANSFER_BANK_LABEL = "Legacy / Unassigned Bank Transfer";
export const PENDING_UNASSIGNED_TRANSFER_LABEL = "Unassigned Transfer";
export const EXTERNAL_DEPOSIT_SOURCE = "Owner / External Deposit";

export function isUnassignedTransferAccount(method?: string | null): boolean {
  const clean = String(method || "").trim().toLowerCase();
  return (
    clean === UNASSIGNED_TRANSFER_BANK_ID.toLowerCase() ||
    clean === UNASSIGNED_TRANSFER_BANK_LABEL.toLowerCase() ||
    clean === PENDING_UNASSIGNED_TRANSFER_LABEL.toLowerCase() ||
    clean === "unassigned bank transfer" ||
    clean === "unassigned"
  );
}

export function isExternalDepositSource(method?: string | null): boolean {
  const clean = String(method || "").trim().toLowerCase();
  return (
    clean === EXTERNAL_DEPOSIT_SOURCE.toLowerCase() ||
    clean === "external deposit" ||
    clean === "owner deposit" ||
    clean === "direct deposit"
  );
}

export function isCashPaymentMethod(method?: string | null): boolean {
  return String(method || "").trim().toLowerCase() === "cash";
}

export function isBankPaymentMethod(method?: string | null): boolean {
  const clean = String(method || "").trim();
  return Boolean(clean) && clean.toLowerCase() !== "cash" && !isExternalDepositSource(clean);
}

export function formatBankAccountLabel(
  bank: Pick<BankAccount, "bank_name" | "account_number">
): string {
  const name = (bank.bank_name || "").trim();
  const num = (bank.account_number || "").trim();
  if (name && num) return `${name} - ${num}`;
  return name || num || "Bank Account";
}

export function parseLegacyBankString(raw?: string | null): BankAccount | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;

  const sepMatch = trimmed.match(/^(.+?)\s*[-:|/]\s*([A-Z0-9-]{4,})$/i);
  if (sepMatch) {
    return {
      id: "bank-primary",
      bank_name: sepMatch[1].trim(),
      account_number: sepMatch[2].trim(),
      opening_balance: 0,
    };
  }

  const trailingDigitsMatch = trimmed.match(/^(.+?)\s+(\d{5,})$/);
  if (trailingDigitsMatch) {
    return {
      id: "bank-primary",
      bank_name: trailingDigitsMatch[1].trim(),
      account_number: trailingDigitsMatch[2].trim(),
      opening_balance: 0,
    };
  }

  return {
    id: "bank-primary",
    bank_name: trimmed,
    account_number: "",
    opening_balance: 0,
  };
}

export function sanitizeBankAccounts(accounts?: BankAccount[] | null): BankAccount[] {
  if (!Array.isArray(accounts)) return [];
  return accounts
    .map((acc, index) => ({
      id: (acc.id || "").trim() || `bank-${index + 1}`,
      bank_name: (acc.bank_name || "").trim(),
      account_number: (acc.account_number || "").trim(),
      account_holder: (acc.account_holder || "").trim() || undefined,
      opening_balance: Number(acc.opening_balance) || 0,
      notes: (acc.notes || "").trim() || undefined,
    }))
    .filter((acc) => acc.bank_name.length > 0 || acc.account_number.length > 0);
}

export function getConfiguredBankAccounts(
  company?: Pick<CompanySettings, "bank_accounts" | "bank_account"> | null
): BankAccount[] {
  const configured = sanitizeBankAccounts(company?.bank_accounts);
  if (configured.length > 0) return configured;

  const legacy = parseLegacyBankString(company?.bank_account);
  return legacy ? [legacy] : [];
}

export function formatPrimaryCompanyBankString(accounts: BankAccount[]): string {
  const clean = sanitizeBankAccounts(accounts);
  if (clean.length === 0) return "";
  return formatBankAccountLabel(clean[0]);
}

export function getDefaultBankPaymentMethod(
  company?: Pick<CompanySettings, "bank_accounts" | "bank_account"> | null
): PaymentMethod {
  const banks = getConfiguredBankAccounts(company);
  if (banks.length > 0) {
    return formatBankAccountLabel(banks[0]);
  }
  return "Transfer";
}

export function matchPaymentMethodToBankAccount(
  method: string | undefined | null,
  accounts: BankAccount[]
): BankAccount | null {
  if (!isBankPaymentMethod(method) || isUnassignedTransferAccount(method) || accounts.length === 0) {
    return null;
  }
  const raw = String(method || "").trim();
  const rawLower = raw.toLowerCase();

  // 1. Exact ID or formatted label match
  for (const bank of accounts) {
    if (bank.id.toLowerCase() === rawLower) return bank;
    if (formatBankAccountLabel(bank).toLowerCase() === rawLower) return bank;
  }

  // 2. Exact account number or bank name match
  for (const bank of accounts) {
    const num = (bank.account_number || "").trim().toLowerCase();
    const name = (bank.bank_name || "").trim().toLowerCase();
    if (num && num === rawLower) return bank;
    if (name && name === rawLower) {
      const sameNameCount = accounts.filter((b) => (b.bank_name || "").trim().toLowerCase() === name).length;
      if (sameNameCount === 1) return bank;
    }
  }

  // 3. Account number substring match (>= 4 chars)
  for (const bank of accounts) {
    const num = (bank.account_number || "").trim().toLowerCase();
    if (num.length >= 4 && rawLower.includes(num)) return bank;
  }

  // 4. Unique bank name containment match
  const nameMatches = accounts.filter((bank) => {
    const name = (bank.bank_name || "").trim().toLowerCase();
    return name.length >= 2 && rawLower.includes(name);
  });
  if (nameMatches.length === 1) {
    return nameMatches[0];
  }

  return null;
}

export function getDisplayPaymentMethodLabel(
  method: string | undefined | null,
  accounts?: BankAccount[]
): string {
  const raw = String(method || "").trim();
  if (!raw) return "Cash";
  if (isCashPaymentMethod(raw)) return "Cash";
  if (accounts && accounts.length > 0) {
    const matched = matchPaymentMethodToBankAccount(raw, accounts);
    if (matched) return formatBankAccountLabel(matched);
  }
  if (raw.toLowerCase() === "transfer") return "Bank Transfer";
  return raw;
}
