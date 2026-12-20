import type {
  Customer,
  CustomerOrder,
  MaterialPurchase,
  PaymentMethod,
  ProformaInvoice,
  SaleRecord,
} from "../types";
import {
  chooseBetterDisplayCase,
  normalizeEntityKey,
  normalizeEntityName,
} from "./format";

export interface SavedCustomerSuggestion {
  customerId?: string;
  name: string;
  phone: string;
  tin: string;
  address: string;
  truck_plate: string;
  driver_name: string;
  account_type?: "Corporate" | "Individual";
  last_unit_price?: number;
}

export interface SavedMaterialVendorSuggestion {
  supplier_name: string;
  material_name: string;
  cement_type?: string;
  unit: MaterialPurchase["unit"];
  unit_price: number;
  machine_id?: string;
  payment_method: PaymentMethod;
  unloaded_by_labour?: boolean;
  reference_no?: string;
  notes?: string;
}

function loadSavedProformasSafe(): ProformaInvoice[] {
  try {
    const raw = localStorage.getItem("app_proforma_invoices_v1");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function buildSavedCustomerSuggestions(params: {
  customers: Customer[];
  sales?: SaleRecord[];
  orders?: CustomerOrder[];
  proformas?: ProformaInvoice[];
}): SavedCustomerSuggestion[] {
  const { customers = [], sales = [], orders = [], proformas } = params;
  const resolvedProformas = proformas ?? loadSavedProformasSafe();
  const map = new Map<string, SavedCustomerSuggestion>();

  const ensureEntry = (name: string, preferCanonical = false): SavedCustomerSuggestion => {
    const clean = normalizeEntityName(name);
    const key = clean.toLowerCase();
    let entry = map.get(key);
    if (!entry) {
      entry = {
        name: clean,
        phone: "",
        tin: "",
        address: "",
        truck_plate: "",
        driver_name: "",
      };
      map.set(key, entry);
    } else if (!preferCanonical) {
      entry.name = chooseBetterDisplayCase(entry.name, clean);
    }
    return entry;
  };

  // 1. Registered customer directory (authoritative names)
  for (const c of customers) {
    if (!normalizeEntityName(c?.name)) continue;
    const entry = ensureEntry(c.name, true);
    entry.customerId = c.id;
    if (c.phone?.trim()) entry.phone = c.phone.trim();
    if (c.tin?.trim()) entry.tin = c.tin.trim();
    if (c.address?.trim()) entry.address = c.address.trim();
    if (c.truck_plate?.trim()) entry.truck_plate = c.truck_plate.trim().toUpperCase();
    if (c.driver_name?.trim()) entry.driver_name = normalizeEntityName(c.driver_name);
    if (c.account_type) entry.account_type = c.account_type;
  }

  // 2. Historical Sales (most recent fills missing fields)
  const sortedSales = [...sales].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  for (const s of sortedSales) {
    if (!normalizeEntityName(s?.customer_name)) continue;
    const entry = ensureEntry(s.customer_name);
    if (!entry.customerId && s.customer_id && s.customer_id !== "new") entry.customerId = s.customer_id;
    if (!entry.phone && s.customer_phone?.trim()) entry.phone = s.customer_phone.trim();
    if (!entry.tin && s.customer_tin?.trim()) entry.tin = s.customer_tin.trim();
    if (!entry.address && s.delivery_location?.trim()) entry.address = s.delivery_location.trim();
    if (!entry.truck_plate && s.truck_plate?.trim()) entry.truck_plate = s.truck_plate.trim().toUpperCase();
    if (!entry.driver_name && s.driver_name?.trim()) entry.driver_name = normalizeEntityName(s.driver_name);
    if (!entry.last_unit_price && s.unit_price) entry.last_unit_price = s.unit_price;
  }

  // 3. Historical Orders & Dispatches
  const sortedOrders = [...orders].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  for (const o of sortedOrders) {
    if (!normalizeEntityName(o?.customer_name)) continue;
    const entry = ensureEntry(o.customer_name);
    if (!entry.customerId && o.customer_id) entry.customerId = o.customer_id;
    if (!entry.phone && o.customer_phone?.trim()) entry.phone = o.customer_phone.trim();
    if (!entry.tin && o.customer_tin?.trim()) entry.tin = o.customer_tin.trim();
    if (!entry.address && o.delivery_location?.trim()) entry.address = o.delivery_location.trim();
    if (!entry.account_type && o.customer_account_type) entry.account_type = o.customer_account_type;
    if (!entry.last_unit_price && o.unit_price) entry.last_unit_price = o.unit_price;

    if (o.dispatches && o.dispatches.length > 0) {
      for (let i = o.dispatches.length - 1; i >= 0; i--) {
        const d = o.dispatches[i];
        if (!entry.truck_plate && d.truck_plate?.trim()) entry.truck_plate = d.truck_plate.trim().toUpperCase();
        if (!entry.driver_name && d.driver_name?.trim()) entry.driver_name = normalizeEntityName(d.driver_name);
        if (!entry.address && d.delivery_location?.trim()) entry.address = d.delivery_location.trim();
      }
    }
  }

  // 4. Saved Proforma Invoices (carries TIN, phone, delivery location)
  const sortedProformas = [...resolvedProformas].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  for (const p of sortedProformas) {
    if (!normalizeEntityName(p?.customer_name)) continue;
    const entry = ensureEntry(p.customer_name);
    if (!entry.customerId && p.customer_id && p.customer_id !== "new") entry.customerId = p.customer_id;
    if (!entry.phone && p.customer_phone?.trim()) entry.phone = p.customer_phone.trim();
    if (!entry.tin && p.customer_tin?.trim()) entry.tin = p.customer_tin.trim();
    if (!entry.address && p.delivery_location?.trim()) entry.address = p.delivery_location.trim();
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function buildSavedMaterialVendorSuggestions(
  materialPurchases: MaterialPurchase[]
): SavedMaterialVendorSuggestion[] {
  const map = new Map<string, SavedMaterialVendorSuggestion>();
  const sorted = [...materialPurchases].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  for (const mp of sorted) {
    const clean = normalizeEntityName(mp.supplier_name);
    if (!clean) continue;
    const key = normalizeEntityKey(clean);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        supplier_name: clean,
        material_name: mp.material_name,
        cement_type: mp.cement_type,
        unit: mp.unit,
        unit_price: Number(mp.unit_price) || 0,
        machine_id: mp.machine_id,
        payment_method: mp.payment_method || "Transfer",
        unloaded_by_labour: mp.unloaded_by_labour,
        reference_no: mp.reference_no,
        notes: mp.notes,
      });
    } else {
      existing.supplier_name = chooseBetterDisplayCase(existing.supplier_name, clean);
    }
  }

  return Array.from(map.values()).sort((a, b) => a.supplier_name.localeCompare(b.supplier_name));
}
