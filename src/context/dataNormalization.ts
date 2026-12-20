import type {
  AuditLogEntry,
  CementOtherUse,
  CementTransaction,
  CompanySettings,
  Customer,
  CustomerOrder,
  CustomerOrderItem,
  CustomerPayment,
  ExpenseRecord,
  HcbStockTransaction,
  HcbType,
  InternalTransferRecord,
  LabourPayment,
  LabourRate,
  Machine,
  ManualVatSaleRecord,
  MaterialPurchase,
  OfficialLetter,
  OrderDispatchItem,
  PayrollTaxRecord,
  ProductionRecord,
  ProformaInvoice,
  PumicePurchase,
  PumiceStockTransaction,
  SaleItem,
  SaleRecord,
  SupplierPayment,
  SupplyAgreement,
  TaxSettlementRecord,
  VatPurchaseRecord,
} from "../types";
import {
  COMPANY_DEFAULTS,
  DEFAULT_HCB_TYPES,
  DEFAULT_LABOUR_RATES,
  normalizeLegacyHcbDescription,
} from "../lib/constants";
import {
  chooseBetterDisplayCase,
  normalizeEntityKey,
  normalizeEntityName,
  toGdnDocumentNumber,
} from "../lib/format";
import { sortDispatchesAsc } from "../lib/tripOrder";
import { getConfiguredBankAccounts } from "../lib/bankAccounts";

export function mergeLabourRates(saved: LabourRate[]): LabourRate[] {
  const map = new Map<string, LabourRate>();
  DEFAULT_LABOUR_RATES.forEach((def) => {
    map.set(def.rate_type.toLowerCase().trim(), { ...def });
  });
  if (Array.isArray(saved)) {
    saved.forEach((item) => {
      if (!item || !item.rate_type) return;
      const key = item.rate_type.toLowerCase().trim();
      if (map.has(key)) {
        map.set(key, { ...map.get(key)!, ...item });
      } else {
        map.set(key, item);
      }
    });
  }
  return Array.from(map.values());
}

export function parseItemsArray<T>(val: unknown): T[] | undefined {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === "string" && val.trim().startsWith("[")) {
    try {
      const arr = JSON.parse(val);
      return Array.isArray(arr) ? (arr as T[]) : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export interface NormalizedLoadedPayload {
  company?: CompanySettings;
  machines?: Machine[];
  hcbTypes?: HcbType[];
  customers?: Customer[];
  orders?: CustomerOrder[];
  productions?: ProductionRecord[];
  sales?: SaleRecord[];
  payments?: CustomerPayment[];
  materialPurchases?: MaterialPurchase[];
  pumicePurchases?: PumicePurchase[];
  supplierPayments?: SupplierPayment[];
  cementTransactions?: CementTransaction[];
  cementOtherUses?: CementOtherUse[];
  hcbTransactions?: HcbStockTransaction[];
  hcbValuationRates?: Record<string, number>;
  expenses?: ExpenseRecord[];
  labourRates?: LabourRate[];
  labourPayments?: LabourPayment[];
  vatPurchases?: VatPurchaseRecord[];
  payrollTaxes?: PayrollTaxRecord[];
  taxSettlements?: TaxSettlementRecord[];
  manualVatSales?: ManualVatSaleRecord[];
  internalTransfers?: InternalTransferRecord[];
  pumiceTransactions?: PumiceStockTransaction[];
  proformaInvoices?: ProformaInvoice[];
  officialLetters?: OfficialLetter[];
  supplyAgreements?: SupplyAgreement[];
  auditLogs?: AuditLogEntry[];
}

export function normalizeLoadedPayload(parsed: any): NormalizedLoadedPayload {
  const out: NormalizedLoadedPayload = {};
  if (!parsed || typeof parsed !== "object") return out;

  if (parsed.company) {
    const comp: CompanySettings = { ...parsed.company };
    if (comp.company_name === undefined) {
      comp.company_name = "";
    }
    if (comp.app_name === undefined) {
      comp.app_name = "";
    }
    if (comp.company_name_am === undefined) {
      comp.company_name_am = "";
    }
    if (comp.tin === undefined) {
      comp.tin = "";
    }
    if ((!Array.isArray(comp.bank_accounts) || comp.bank_accounts.length === 0) && comp.bank_account) {
      comp.bank_accounts = getConfiguredBankAccounts(comp);
    }
    out.company = comp;
  }

  if (Array.isArray(parsed.machines) && parsed.machines.length > 0) {
    out.machines = parsed.machines;
  }

  if (Array.isArray(parsed.hcbTypes) && parsed.hcbTypes.length > 0) {
    const defaultMap = new Map(DEFAULT_HCB_TYPES.map((d) => [d.id, d]));
    const filtered: HcbType[] = (parsed.hcbTypes as HcbType[])
      .filter((t) => t.id !== "hcb-hourdis-24")
      .map((t) => {
        const def = defaultMap.get(t.id);
        const normalizedDesc = normalizeLegacyHcbDescription(t.code, t.description);
        const finalDesc = normalizedDesc || def?.description || t.description;
        const panelsPerBag = t.panels_per_cement_bag ?? def?.panels_per_cement_bag ?? 15;
        return {
          ...t,
          description: finalDesc,
          panels_per_cement_bag: panelsPerBag,
        };
      });
    const ids = new Set(filtered.map((t) => t.id));
    DEFAULT_HCB_TYPES.forEach((def) => {
      if (!ids.has(def.id)) {
        filtered.push(def);
      }
    });
    out.hcbTypes = filtered;
  }

  const rawCustomers: Customer[] = Array.isArray(parsed.customers) ? parsed.customers : [];
  const rawOrders: CustomerOrder[] = Array.isArray(parsed.orders) ? parsed.orders : [];
  const rawSales: SaleRecord[] = Array.isArray(parsed.sales) ? parsed.sales : [];
  const rawMatPurchases: MaterialPurchase[] = Array.isArray(parsed.materialPurchases)
    ? parsed.materialPurchases
    : [];
  const rawPumicePurchases: PumicePurchase[] = Array.isArray(parsed.pumicePurchases)
    ? parsed.pumicePurchases
    : [];
  const rawSupPayments: SupplierPayment[] = Array.isArray(parsed.supplierPayments)
    ? parsed.supplierPayments
    : [];

  // 1. Merge case-duplicate Customers (e.g. "abebe" + "ABEBE") & strip legacy "INV" prefix
  const custMap = new Map<string, Customer>();
  const custIdRemap = new Map<string, string>();
  for (const c of rawCustomers) {
    const cleanName = normalizeEntityName(c?.name);
    const key = cleanName.toLowerCase();
    if (!key) continue;
    const cleanedPrefix =
      c.invoice_prefix?.trim().toUpperCase() === "INV" ? undefined : c.invoice_prefix;
    const existing = custMap.get(key);
    if (!existing) {
      custMap.set(key, { ...c, name: cleanName, invoice_prefix: cleanedPrefix });
      custIdRemap.set(c.id, c.id);
    } else {
      custIdRemap.set(c.id, existing.id);
      existing.name = chooseBetterDisplayCase(existing.name, cleanName);
      if (!existing.invoice_prefix && cleanedPrefix) existing.invoice_prefix = cleanedPrefix;
      if (!existing.phone && c.phone?.trim()) existing.phone = c.phone.trim();
      if (!existing.tin && c.tin?.trim()) existing.tin = c.tin.trim();
      if (!existing.address && c.address?.trim()) existing.address = c.address.trim();
      if (!existing.truck_plate && c.truck_plate?.trim()) {
        existing.truck_plate = c.truck_plate.trim().toUpperCase();
      }
      if (!existing.driver_name && c.driver_name?.trim()) {
        existing.driver_name = normalizeEntityName(c.driver_name);
      }
      if (!existing.credit_limit && c.credit_limit) existing.credit_limit = c.credit_limit;
    }
  }

  const dedupedCustomers = Array.from(custMap.values());
  const custByKey = new Map<string, Customer>(
    dedupedCustomers.map((c) => [normalizeEntityKey(c.name), c])
  );
  const custById = new Map<string, Customer>(dedupedCustomers.map((c) => [c.id, c]));

  const normalizedOrders = rawOrders.map((o) => {
    const remappedId = o.customer_id ? custIdRemap.get(o.customer_id) || o.customer_id : undefined;
    const matchedCust =
      (remappedId ? custById.get(remappedId) : undefined) ||
      custByKey.get(normalizeEntityKey(o.customer_name));
    const parsedItems = parseItemsArray<CustomerOrderItem>((o as any).items ?? (o as any).items_json);
    const normalizedOrderInv = toGdnDocumentNumber(o.sale_invoice_no) || o.sale_invoice_no;
    const parsedDispatches = Array.isArray(o.dispatches)
      ? sortDispatchesAsc(
          o.dispatches.map((d) => {
            const dItems = parseItemsArray<OrderDispatchItem>((d as any).items ?? (d as any).items_json);
            const normalizedDispInv = toGdnDocumentNumber(d.sale_invoice_no) || d.sale_invoice_no;
            return {
              ...d,
              ...(normalizedDispInv ? { sale_invoice_no: normalizedDispInv } : {}),
              ...(dItems ? { items: dItems } : {}),
            };
          })
        )
      : o.dispatches;
    return {
      ...o,
      ...(normalizedOrderInv ? { sale_invoice_no: normalizedOrderInv } : {}),
      items: parsedItems && parsedItems.length > 0 ? parsedItems : undefined,
      dispatches: parsedDispatches,
      customer_id: matchedCust ? matchedCust.id : o.customer_id,
      customer_name: matchedCust ? matchedCust.name : normalizeEntityName(o.customer_name),
    };
  });

  const normalizedSales = rawSales.map((s) => {
    const remappedId = s.customer_id ? custIdRemap.get(s.customer_id) || s.customer_id : undefined;
    const matchedCust =
      (remappedId ? custById.get(remappedId) : undefined) ||
      custByKey.get(normalizeEntityKey(s.customer_name));
    const parsedItems = parseItemsArray<SaleItem>((s as any).items ?? (s as any).items_json);
    return {
      ...s,
      invoice_no: toGdnDocumentNumber(s.invoice_no) || s.invoice_no,
      items: parsedItems && parsedItems.length > 0 ? parsedItems : undefined,
      customer_id: matchedCust ? matchedCust.id : s.customer_id,
      customer_name: matchedCust ? matchedCust.name : normalizeEntityName(s.customer_name),
    };
  });

  // 2. Canonicalize Material Suppliers across purchases & supplierPayments
  const supplierDisplayMap = new Map<string, string>();
  for (const mp of rawMatPurchases) {
    const clean = normalizeEntityName(mp.supplier_name);
    const key = clean.toLowerCase();
    if (!key) continue;
    supplierDisplayMap.set(key, chooseBetterDisplayCase(supplierDisplayMap.get(key), clean));
  }
  const normalizedMatPurchases = rawMatPurchases.map((mp) => {
    const key = normalizeEntityKey(mp.supplier_name);
    const canon = key
      ? supplierDisplayMap.get(key) || normalizeEntityName(mp.supplier_name)
      : mp.supplier_name;
    return canon !== mp.supplier_name ? { ...mp, supplier_name: canon } : mp;
  });

  // 3. Canonicalize Pumice Owners / Drivers / Places
  const pumiceOwnerMap = new Map<string, string>();
  const pumiceDriverMap = new Map<string, string>();
  const pumicePlaceMap = new Map<string, string>();
  for (const pp of rawPumicePurchases) {
    const ow = normalizeEntityName(pp.owner_name);
    if (ow) {
      pumiceOwnerMap.set(ow.toLowerCase(), chooseBetterDisplayCase(pumiceOwnerMap.get(ow.toLowerCase()), ow));
    }
    const dr = normalizeEntityName(pp.supplier_driver_name);
    if (dr) {
      pumiceDriverMap.set(dr.toLowerCase(), chooseBetterDisplayCase(pumiceDriverMap.get(dr.toLowerCase()), dr));
    }
    const pl = normalizeEntityName(pp.material_place);
    if (pl) {
      pumicePlaceMap.set(pl.toLowerCase(), chooseBetterDisplayCase(pumicePlaceMap.get(pl.toLowerCase()), pl));
    }
  }
  const normalizedPumicePurchases = rawPumicePurchases.map((pp) => ({
    ...pp,
    owner_name: pp.owner_name
      ? pumiceOwnerMap.get(normalizeEntityKey(pp.owner_name)) || normalizeEntityName(pp.owner_name)
      : "",
    supplier_driver_name: pp.supplier_driver_name
      ? pumiceDriverMap.get(normalizeEntityKey(pp.supplier_driver_name)) ||
        normalizeEntityName(pp.supplier_driver_name)
      : "",
    material_place: pp.material_place
      ? pumicePlaceMap.get(normalizeEntityKey(pp.material_place)) ||
        normalizeEntityName(pp.material_place)
      : "",
  }));

  const normalizedSupPayments = rawSupPayments.map((sp) => {
    const key = normalizeEntityKey(sp.supplier_name);
    const canon =
      supplierDisplayMap.get(key) ||
      pumiceOwnerMap.get(key) ||
      pumiceDriverMap.get(key) ||
      normalizeEntityName(sp.supplier_name);
    return canon && canon !== sp.supplier_name ? { ...sp, supplier_name: canon } : sp;
  });

  // Parse items_json for labour_payments if loaded raw from SQLite
  const normalizedLabourPayments = Array.isArray(parsed.labourPayments)
    ? (parsed.labourPayments as LabourPayment[]).map((lp) => {
        const lpItems = parseItemsArray<any>((lp as any).items ?? (lp as any).items_json);
        return lpItems ? { ...lp, items: lpItems } : lp;
      })
    : undefined;

  if (Array.isArray(parsed.customers)) out.customers = dedupedCustomers;
  if (Array.isArray(parsed.orders)) out.orders = normalizedOrders;
  if (Array.isArray(parsed.productions)) out.productions = parsed.productions;
  if (Array.isArray(parsed.sales)) out.sales = normalizedSales;
  if (Array.isArray(parsed.payments)) out.payments = parsed.payments;
  if (Array.isArray(parsed.materialPurchases)) out.materialPurchases = normalizedMatPurchases;
  if (Array.isArray(parsed.pumicePurchases)) out.pumicePurchases = normalizedPumicePurchases;
  if (Array.isArray(parsed.supplierPayments)) out.supplierPayments = normalizedSupPayments;
  if (Array.isArray(parsed.cementTransactions)) out.cementTransactions = parsed.cementTransactions;
  if (Array.isArray(parsed.cementOtherUses)) out.cementOtherUses = parsed.cementOtherUses;
  if (Array.isArray(parsed.hcbTransactions)) out.hcbTransactions = parsed.hcbTransactions;
  if (parsed.hcbValuationRates) out.hcbValuationRates = parsed.hcbValuationRates;
  if (Array.isArray(parsed.expenses)) out.expenses = parsed.expenses;
  if (Array.isArray(parsed.labourRates)) out.labourRates = mergeLabourRates(parsed.labourRates);
  if (normalizedLabourPayments) out.labourPayments = normalizedLabourPayments;
  if (Array.isArray(parsed.vatPurchases)) out.vatPurchases = parsed.vatPurchases;
  if (Array.isArray(parsed.payrollTaxes)) out.payrollTaxes = parsed.payrollTaxes;
  if (Array.isArray(parsed.taxSettlements)) out.taxSettlements = parsed.taxSettlements;
  if (Array.isArray(parsed.manualVatSales)) out.manualVatSales = parsed.manualVatSales;
  if (Array.isArray(parsed.internalTransfers)) out.internalTransfers = parsed.internalTransfers;
  if (Array.isArray(parsed.pumiceTransactions)) out.pumiceTransactions = parsed.pumiceTransactions;

  // Accept proformas / officialLetters / supplyAgreements either at top-level or inside bundle.extras
  const rawExtras =
    parsed.extras && typeof parsed.extras === "object" && !Array.isArray(parsed.extras)
      ? parsed.extras
      : {};
  const rawProformas = Array.isArray(parsed.proformaInvoices)
    ? parsed.proformaInvoices
    : Array.isArray(rawExtras.proformas)
    ? rawExtras.proformas
    : undefined;
  const rawLetters = Array.isArray(parsed.officialLetters)
    ? parsed.officialLetters
    : Array.isArray(rawExtras.officialLetters)
    ? rawExtras.officialLetters
    : undefined;
  const rawAgreements = Array.isArray(parsed.supplyAgreements)
    ? parsed.supplyAgreements
    : Array.isArray(rawExtras.supplyAgreements)
    ? rawExtras.supplyAgreements
    : undefined;

  if (rawProformas) out.proformaInvoices = rawProformas;
  if (rawLetters) out.officialLetters = rawLetters;
  if (rawAgreements) out.supplyAgreements = rawAgreements;
  if (Array.isArray(parsed.auditLogs)) out.auditLogs = parsed.auditLogs;

  return out;
}
