import { useSyncExternalStore } from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { notifySuccess } from "./notify";
import {
  ETHIOPIAN_MONTHS,
  formatEthiopianDate,
  toEthiopianDate,
} from "./ethiopianCalendar";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const HIDE_AMOUNTS_STORAGE_KEY = "app_hide_amounts_v1";
export const MASKED_AMOUNT_PLACEHOLDER = "•••••";

const amountsHiddenListeners = new Set<() => void>();

function readInitialAmountsHidden(): boolean {
  try {
    return typeof window !== "undefined" && localStorage.getItem(HIDE_AMOUNTS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

let amountsHiddenState = readInitialAmountsHidden();
let isPrintingMedia = false;

function notifyAmountsHiddenListeners() {
  amountsHiddenListeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeprint", () => {
    if (!isPrintingMedia) {
      isPrintingMedia = true;
      notifyAmountsHiddenListeners();
    }
  });
  window.addEventListener("afterprint", () => {
    if (isPrintingMedia) {
      isPrintingMedia = false;
      notifyAmountsHiddenListeners();
    }
  });
}

export function getAmountsHidden(): boolean {
  return amountsHiddenState;
}

export function isAmountsMasked(): boolean {
  return amountsHiddenState && !isPrintingMedia;
}

export function setAmountsHidden(hidden: boolean): void {
  if (amountsHiddenState === hidden) return;
  amountsHiddenState = hidden;
  try {
    localStorage.setItem(HIDE_AMOUNTS_STORAGE_KEY, String(hidden));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-hide-amounts", String(hidden));
  }
  notifyAmountsHiddenListeners();
}

export function toggleAmountsHidden(): void {
  setAmountsHidden(!amountsHiddenState);
}

export function subscribeAmountsHidden(listener: () => void): () => void {
  amountsHiddenListeners.add(listener);
  return () => {
    amountsHiddenListeners.delete(listener);
  };
}

export function useAmountsHidden(): boolean {
  return useSyncExternalStore(
    subscribeAmountsHidden,
    getAmountsHidden,
    () => false
  );
}

export async function copyReceiptText(message: string, toastMessage = "Receipt text copied to clipboard.") {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(message);
    }
  } catch (e) {
    console.error(e);
  }
  notifySuccess(toastMessage);
}

export interface FormatCurrencyOptions {
  unmasked?: boolean;
}

export function formatCurrency(
  amount: number | string | undefined | null,
  currency = "Br",
  options?: FormatCurrencyOptions
): string {
  const displayCurrency = !currency || currency === "ETB" ? "Br" : currency;
  if (!options?.unmasked && !isPrintingMedia && amountsHiddenState) {
    return `${displayCurrency} ${MASKED_AMOUNT_PLACEHOLDER}`;
  }
  const val = Number(amount) || 0;
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.005;
  return `${displayCurrency} ${val.toLocaleString("en-US", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatExactCurrency(
  amount: number | string | undefined | null,
  currency = "Br"
): string {
  return formatCurrency(amount, currency, { unmasked: true });
}

export interface SaleTaxBreakdown {
  grossTotal: number;
  beforeVat: number;
  vatAmount: number;
  whtAmount: number;
  netTotal: number;
}

export const WHT_BEFORE_VAT_THRESHOLD = 20000;

function roundCurrency2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function isBeforeVatWhtEligible(grossTotal: number, withVat?: boolean): boolean {
  const gross = Math.max(0, Number(grossTotal) || 0);
  if (!withVat || gross <= 0) return false;
  return roundCurrency2(gross / 1.15) >= WHT_BEFORE_VAT_THRESHOLD;
}

export function calculateSaleTaxBreakdown(
  grossTotal: number,
  withVat?: boolean,
  withWht?: boolean
): SaleTaxBreakdown {
  const gross = Math.max(0, Number(grossTotal) || 0);
  if (!withVat || gross <= 0) {
    const rounded = roundCurrency2(gross);
    return {
      grossTotal: rounded,
      beforeVat: rounded,
      vatAmount: 0,
      whtAmount: 0,
      netTotal: rounded,
    };
  }
  const beforeVat = gross / 1.15;
  const vatAmount = gross - beforeVat;
  const eligibleForWht = Boolean(withVat && withWht && roundCurrency2(beforeVat) >= WHT_BEFORE_VAT_THRESHOLD);
  const whtAmount = eligibleForWht ? roundCurrency2(beforeVat * 0.03) : 0;
  const netTotal = Math.max(0, roundCurrency2(gross - whtAmount));
  return {
    grossTotal: roundCurrency2(gross),
    beforeVat: roundCurrency2(beforeVat),
    vatAmount: roundCurrency2(vatAmount),
    whtAmount,
    netTotal,
  };
}

export function getSaleNetRevenue(sale: { total_price?: number; with_vat?: boolean }): number {
  return Number(sale.total_price) || 0;
}

export function getSaleWhtAmount(sale: {
  total_price?: number;
  with_vat?: boolean;
  with_wht?: boolean;
  wht_amount?: number;
  tax_batch_id?: string;
}): number {
  if (!sale.with_vat || !sale.with_wht) return 0;
  const net = Number(sale.total_price) || 0;
  const explicit = Number(sale.wht_amount);
  if (Number.isFinite(explicit) && explicit > 0) {
    if (!sale.tax_batch_id && net > 0) {
      const beforeVat = roundCurrency2((net + explicit) / 1.15);
      if (beforeVat < WHT_BEFORE_VAT_THRESHOLD) return 0;
    }
    return roundCurrency2(explicit);
  }
  if (net <= 0) return 0;
  const recoveredBeforeVat = roundCurrency2(net / 1.12);
  if (recoveredBeforeVat < WHT_BEFORE_VAT_THRESHOLD) return 0;
  return roundCurrency2((net * 0.03) / 1.12);
}

export function getSaleVatAmount(sale: {
  total_price?: number;
  with_vat?: boolean;
  with_wht?: boolean;
  wht_amount?: number;
  tax_batch_id?: string;
}): number {
  if (!sale.with_vat) return 0;
  const gross = (Number(sale.total_price) || 0) + getSaleWhtAmount(sale);
  return roundCurrency2((gross * 15) / 115);
}

export function formatNumber(n: number | string | undefined | null): string {
  const val = Number(n) || 0;
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.0001;
  return hasDecimals
    ? val.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : Math.round(val).toLocaleString("en-US");
}

export function todayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const SHORT_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function getShortDayName(dateStr: string | undefined | null): string {
  if (!dateStr) return "";
  try {
    const trimmed = String(dateStr).trim();
    if (!trimmed) return "";
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00` : trimmed;
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return "";
    return SHORT_DAY_NAMES[d.getDay()] || "";
  } catch {
    return "";
  }
}

export function formatGregorianDate(dateStr: string | undefined | null): string {
  if (!dateStr) return "-";
  try {
    const normalized = dateStr.length === 10 ? `${dateStr}T12:00:00` : dateStr;
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export function formatGregorianDateWithDay(dateStr: string | undefined | null): string {
  const formatted = formatGregorianDate(dateStr);
  if (formatted === "-") return "-";
  const day = getShortDayName(dateStr);
  return day ? `${formatted}, ${day}` : formatted;
}

export function formatDate(dateStr: string | undefined | null): string {
  if (!dateStr) return "-";
  try {
    return formatEthiopianDate(dateStr, "en");
  } catch {
    return dateStr;
  }
}

export function formatDateWithDay(dateStr: string | undefined | null): string {
  const formatted = formatDate(dateStr);
  if (formatted === "-") return "-";
  const day = getShortDayName(dateStr);
  return day ? `${formatted}, ${day}` : formatted;
}

export function formatShortDateWithDay(dateStr: string | undefined | null): string {
  if (!dateStr) return "-";
  try {
    const eth = toEthiopianDate(dateStr);
    const mInfo = ETHIOPIAN_MONTHS[eth.month - 1] || ETHIOPIAN_MONTHS[0];
    const day = getShortDayName(dateStr);
    return day ? `${mInfo.shortEn} ${eth.day}, ${day}` : `${mInfo.shortEn} ${eth.day}`;
  } catch {
    return dateStr;
  }
}

export function formatDateTime(dateStr: string | undefined | null): string {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return formatDate(dateStr);
    const hours = String(d.getHours()).padStart(2, "0");
    const minutes = String(d.getMinutes()).padStart(2, "0");
    return `${formatEthiopianDate(d, "en")} ${hours}:${minutes}`;
  } catch {
    return dateStr;
  }
}

export function formatTime(dateStr: string | undefined | null): string {
  if (!dateStr) return "";
  try {
    const trimmed = String(dateStr).trim();
    if (!trimmed || /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return "";
    const d = new Date(trimmed);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

export function startOfWeek(date: Date = new Date()): Date {
  const d = new Date(date);
  const day = d.getDay(); // 0 is Sunday
  d.setDate(d.getDate() - day); // Start week on Sunday
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfWeek(date: Date = new Date()): Date {
  const start = startOfWeek(date);
  const end = new Date(start);
  end.setDate(start.getDate() + 6); // End week on Saturday
  end.setHours(23, 59, 59, 999);
  return end;
}

export function inRange(dateStr: string, from?: string, to?: string): boolean {
  if (!dateStr) return false;
  const target = dateStr.split("T")[0];
  if (from && target < from) return false;
  if (to && target > to) return false;
  return true;
}

export function getSundayToSaturdayWeek(targetDate?: Date | string): {
  sunday: Date;
  saturday: Date;
  sundayISO: string;
  saturdayISO: string;
  weekLabel: string;
} {
  const base = targetDate
    ? typeof targetDate === "string"
      ? new Date(targetDate.length === 10 ? targetDate + "T12:00:00" : targetDate)
      : new Date(targetDate)
    : new Date();
  const sunday = startOfWeek(base);
  const saturday = endOfWeek(base);
  const sundayISO = isoDate(sunday);
  const saturdayISO = isoDate(saturday);
  return {
    sunday,
    saturday,
    sundayISO,
    saturdayISO,
    weekLabel: `${formatDate(sundayISO)} – ${formatDate(saturdayISO)}`,
  };
}

export interface CustomerPrefixRef {
  id?: string;
  name?: string;
  invoice_prefix?: string;
}

function cleanInvoicePrefix(rawPrefix?: string | null): string {
  return String(rawPrefix || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

/**
 * Resolves the delivery document prefix for a buyer/customer:
 * - If an explicit customer `invoice_prefix` exception is configured (e.g. "SAN" or "MID"), returns it.
 * - Built-in exception: San / Sante buyers default to "SAN" unless overridden.
 * - All other buyers without an exception use normal "GDN".
 */
export function getCustomerInvoicePrefix(
  buyerName?: string | null,
  customerOrList?: string | CustomerPrefixRef | CustomerPrefixRef[] | null
): string {
  if (typeof customerOrList === "string") {
    const explicit = cleanInvoicePrefix(customerOrList);
    if (explicit) return explicit;
  } else if (customerOrList && !Array.isArray(customerOrList) && typeof customerOrList === "object") {
    const explicit = cleanInvoicePrefix(customerOrList.invoice_prefix);
    if (explicit) return explicit;
  }

  const rawName = String(
    buyerName ||
      (customerOrList && !Array.isArray(customerOrList) && typeof customerOrList === "object"
        ? customerOrList.name
        : "") ||
      ""
  ).trim();

  if (Array.isArray(customerOrList) && rawName) {
    const targetKey = normalizeEntityKey(rawName);
    const matched = customerOrList.find((c) => normalizeEntityKey(c.name) === targetKey);
    if (matched) {
      const explicit = cleanInvoicePrefix(matched.invoice_prefix);
      if (explicit) return explicit;
    }
  }

  if (/^san(?:te)?(?:\b|[^a-z])/i.test(rawName)) {
    return "SAN";
  }

  return "GDN";
}

/**
 * Generates the next sequential code formatted starting from 001.
 * e.g. ORD-001, GDN-001, SAN-001, PUR-001, RCPT-001
 */
export function getNextSequentialCode(
  existingCodes: (string | undefined | null)[],
  prefix: string,
  minDigits: number = 3
): string {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let maxNum = 0;
  for (const code of existingCodes) {
    if (!code) continue;
    const trimmed = String(code).trim();
    // Check direct pattern like ORD-001, SAN-001, FS-000001, FS 000001, or ORD-1
    const directRegex = new RegExp(`^${escapedPrefix}[-\\s]*(\\d+)$`, "i");
    const mDirect = trimmed.match(directRegex);
    if (mDirect) {
      const n = parseInt(mDirect[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
      continue;
    }
    // Check year prefix pattern like ORD-2026-001 or INV-2026-101
    const yearRegex = new RegExp(`^${escapedPrefix}-\\d{4}-(\\d+)$`, "i");
    const mYear = trimmed.match(yearRegex);
    if (mYear) {
      const n = parseInt(mYear[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
      continue;
    }
    // Fallback: search for numbers attached to prefix
    if (trimmed.toUpperCase().startsWith(prefix.toUpperCase())) {
      const digits = trimmed.replace(/\D/g, "");
      const n = parseInt(digits, 10);
      if (!isNaN(n) && n > maxNum && n < 10000000) maxNum = n;
    }
  }
  const nextNum = maxNum + 1;
  return `${prefix}-${String(nextNum).padStart(minDigits, "0")}`;
}

/**
 * Generates the next sequential FS number in uniform "FS-000001" format
 * across Direct Sales, Order Dispatches, and Manual VAT Sales.
 */
export function getNextFsNumber(
  sales: Array<{ fs_no?: string | null }> = [],
  orders: Array<{ fs_no?: string | null; dispatches?: Array<{ fs_no?: string | null }> }> = [],
  manualVatSales: Array<{ fs_no?: string | null; invoice_no?: string | null }> = []
): string {
  const existingFs = [
    ...sales.map((s) => s.fs_no),
    ...orders.flatMap((o) => [
      o.fs_no,
      ...((o.dispatches || []).map((d) => d.fs_no)),
    ]),
    ...manualVatSales.flatMap((m) => [m.fs_no, m.invoice_no]),
  ].filter((v): v is string => {
    const trimmed = String(v || "").trim();
    return Boolean(trimmed && trimmed.toUpperCase() !== "FS 000000" && trimmed.toUpperCase() !== "FS-000000");
  });
  return getNextSequentialCode(existingFs, "FS", 6);
}

/**
 * Generates the next sequential sales/dispatch delivery note number using normal "GDN"
 * or the customer's exception prefix (e.g. SAN-001, SAN-002).
 */
export function getNextCustomerInvoiceNumber(
  existingInvoiceNos: (string | undefined | null)[],
  buyerName?: string | null,
  minDigits: number = 3,
  customerOrList?: string | CustomerPrefixRef | CustomerPrefixRef[] | null
): string {
  const prefix = getCustomerInvoicePrefix(buyerName, customerOrList);
  return getNextSequentialCode(existingInvoiceNos, prefix, minDigits);
}

/**
 * Normalizes legacy default delivery document numbers (e.g. "INV-001" -> "GDN-001", "DEL-INV" -> "GDN")
 * while preserving customer exception prefixes (e.g. "SAN-001"), manual VAT invoices ("M-INV-001"),
 * and deposit entries ("DEP-001").
 */
export function toGdnDocumentNumber(code?: string | null): string {
  const raw = String(code || "").trim();
  if (!raw) return "";
  if (/^(?:DEL-)?INV$/i.test(raw)) return "GDN";
  const match = raw.match(/^INV-(\s*\d+.*)$/i);
  if (match) {
    return `GDN-${match[1].trim()}`;
  }
  return raw;
}

/**
 * Expands a starting sequential invoice code (e.g. "SAN-001") into `count` consecutive codes
 * (e.g. ["SAN-001", "SAN-002", "SAN-003"]). If baseInvoiceNo is empty/non-numeric, returns `count` empty strings.
 */
export function getSequentialInvoiceBatch(
  baseInvoiceNo?: string | null,
  count: number = 1
): string[] {
  const safeCount = Math.max(1, Math.min(20, Math.floor(count) || 1));
  const raw = String(baseInvoiceNo || "").trim();
  if (!raw) {
    return Array.from({ length: safeCount }, () => "");
  }
  const match = raw.match(/^(.*?)(\d+)$/);
  if (!match) {
    return Array.from({ length: safeCount }, () => raw);
  }
  const [, prefixPart, digitsPart] = match;
  const startNum = parseInt(digitsPart, 10);
  const padWidth = digitsPart.length;
  return Array.from({ length: safeCount }, (_, idx) => {
    const nextNum = startNum + idx;
    return `${prefixPart}${String(nextNum).padStart(padWidth, "0")}`;
  });
}

/**
 * Collapses repeated whitespace and trims leading/trailing spaces from entity names.
 */
export function normalizeEntityName(value: string | undefined | null): string {
  return String(value || "").trim().replace(/\s+/g, " ");
}

/**
 * Returns a case-insensitive, whitespace-normalized key for matching/deduplicating entity names.
 */
export function normalizeEntityKey(value: string | undefined | null): string {
  return normalizeEntityName(value).toLowerCase();
}

/**
 * When merging two case-variants of the same name (e.g. "abebe" vs "Abebe" vs "ABEBE"),
 * prefers mixed/title casing over all-uppercase, and all-uppercase over all-lowercase.
 */
export function chooseBetterDisplayCase(existing: string | undefined | null, incoming: string | undefined | null): string {
  const a = normalizeEntityName(existing);
  const b = normalizeEntityName(incoming);
  if (!a) return b;
  if (!b) return a;

  const score = (s: string) => {
    const hasLower = s !== s.toUpperCase();
    const hasUpper = s !== s.toLowerCase();
    if (hasLower && hasUpper) return 3; // Mixed / Title case
    if (hasUpper && !hasLower) return 2; // ALL CAPS
    return 1; // all lowercase
  };

  return score(b) > score(a) ? b : a;
}

/**
 * Resolves inputName to the canonical display casing of an existing matching name (if any),
 * or returns the whitespace-normalized inputName.
 */
export function canonicalizeEntityName(
  inputName: string | undefined | null,
  existingNames: Iterable<string | undefined | null>
): string {
  const clean = normalizeEntityName(inputName);
  if (!clean) return "";
  const targetKey = clean.toLowerCase();
  for (const candidate of existingNames) {
    const cleanCand = normalizeEntityName(candidate);
    if (cleanCand && cleanCand.toLowerCase() === targetKey) {
      return cleanCand;
    }
  }
  return clean;
}
