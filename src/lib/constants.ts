import type { CompanySettings, HcbType, Machine, LabourRate } from "../types";

export const COMPANY_DEFAULTS: CompanySettings = {
  app_name: "",
  subtitle: "",
  company_name: "",
  company_name_am: "",
  tin: "",
  phone: "",
  email: "",
  address: "",
  subcity: "",
  woreda: "",
  house_no: "",
  city: "",
  country: "",
  currency: "Br",
  date_format: "DD/MM/YYYY",
  cement_low_threshold: 50,
  cement_critical_threshold: 8,
  manager_name: "",
  cashier_name: "",
};

export function normalizeTin(raw?: string | null): string {
  const val = (raw || "").trim();
  if (!val || /^(n\/a|na|none|nil|not\s*set|-+|—+)$/i.test(val)) {
    return "";
  }
  return val;
}

export function getCompanyPrintDetails(company?: Partial<CompanySettings> | null) {
  const name = (company?.company_name || "").trim();
  const nameAm = (company?.company_name_am || "").trim();
  const phone = (company?.phone || "").trim();
  const email = (company?.email || "").trim();
  const subcity = (company?.subcity || company?.city || "").trim();
  const woreda = (company?.woreda || "").trim();
  const houseNo = (company?.house_no || "").trim();
  const address = [
    company?.address?.trim(),
    subcity,
    woreda ? `Woreda ${woreda}` : "",
    houseNo ? `H.No ${houseNo}` : "",
    company?.country?.trim(),
  ]
    .filter(Boolean)
    .join(", ");
  const tin = normalizeTin(company?.tin);
  return { name, nameAm, phone, email, address, subcity, woreda, houseNo, tin };
}

export const DEFAULT_MACHINES: Machine[] = [
  {
    id: "m-1",
    code: "M1",
    name: "Machine 1 (Hydraulic)",
    status: "active",
    operator_name: "Alemayehu T.",
    machine_operator_rate: 2800,
    machine_operator_rate_unit: "Weekly",
    mixer_operator_name: "Dawit K.",
    mixer_operator_rate: 2500,
    mixer_operator_rate_unit: "Weekly",
    notes: "Primary stationary press with dedicated panel stacking",
  },
  {
    id: "m-2",
    code: "M2",
    name: "Machine 2 (Egg Layer)",
    status: "active",
    operator_name: "Kassahun B.",
    machine_operator_rate: 2400,
    machine_operator_rate_unit: "Weekly",
    mixer_operator_name: "Binyam M.",
    mixer_operator_rate: 2200,
    mixer_operator_rate_unit: "Weekly",
    notes: "Secondary mobile block machine",
  },
];

export const DEFAULT_HCB_TYPES: HcbType[] = [
  { id: "hcb-10", code: "HCB 10", name: "HCB 10", blocks_per_panel: 6, panels_per_cement_bag: 15, default_price: 24, description: "10×20×40" },
  { id: "hcb-15", code: "HCB 15", name: "HCB 15", blocks_per_panel: 5, panels_per_cement_bag: 15, default_price: 28, description: "15×20×40" },
  { id: "hcb-20", code: "HCB 20", name: "HCB 20", blocks_per_panel: 4, panels_per_cement_bag: 15, default_price: 34, description: "20×20×40" },
  { id: "hcb-24", code: "HCB 24", name: "HCB 24", blocks_per_panel: 3, panels_per_cement_bag: 15, default_price: 42, description: "HCB 24 CM" },
];

export const DEFAULT_LABOUR_RATES: LabourRate[] = [
  { id: "lr-1", rate_type: "Produce Panel (Per Panel)", unit: "Per Panel", rate_amount: 10.0, effective_date: "2026-01-01", description: "Production line block casting per pallet/panel" },
  { id: "lr-2", rate_type: "HCB Loading (Per Block)", unit: "Per Block", rate_amount: 0.70, effective_date: "2026-01-01", description: "Loading finished blocks onto delivery trucks" },
  { id: "lr-3", rate_type: "Machine Operator (Weekly)", unit: "Weekly", rate_amount: 2800, effective_date: "2026-01-01", description: "Hydraulic block press operator weekly salary" },
  { id: "lr-4", rate_type: "Machine Operator (Per Day)", unit: "Per Day", rate_amount: 400, effective_date: "2026-01-01", description: "Daily rate hydraulic block press operator" },
  { id: "lr-5", rate_type: "Mixer Operator (Weekly)", unit: "Weekly", rate_amount: 2500, effective_date: "2026-01-01", description: "Raw material mixer technician weekly wage" },
  { id: "lr-6", rate_type: "Mixer Operator (Per Day)", unit: "Per Day", rate_amount: 350, effective_date: "2026-01-01", description: "Daily rate raw material mixer technician" },
  { id: "lr-7", rate_type: "Panel Guy (Per Day)", unit: "Per Day", rate_amount: 350, effective_date: "2026-01-01", description: "Machine panel feeding and pallet line assistant" },
  { id: "lr-8", rate_type: "Cement Unloading (Per Quintal)", unit: "Per Quintal", rate_amount: 15.0, effective_date: "2026-01-01", description: "Offloading cement bags from freight trucks (100kg/2 bags)" },
  { id: "lr-9", rate_type: "Cement Unloading (Per Bag)", unit: "Per Bag", rate_amount: 7.5, effective_date: "2026-01-01", description: "Offloading individual 50kg cement bags" },
  { id: "lr-12", rate_type: "Daily Helper / General Labour (Per Day)", unit: "Per Day", rate_amount: 300, effective_date: "2026-01-01", description: "General yard assistant and site cleaner" },
];

export const MATERIALS = ["Cement", "Pumice", "Aggregate", "Water", "Chemical"] as const;

/**
 * Normalizes legacy HCB descriptions (e.g. "HCB 10", "HCB 10 Cm", "10 cm")
 * to standard factory block dimension labels ("10×20×40", "15×20×40", "20×20×40", "HCB 24 CM").
 */
export function normalizeLegacyHcbDescription(code?: string, description?: string): string {
  const raw = (description || "").trim();
  const codeUpper = (code || "").trim().toUpperCase();
  const rawLower = raw.toLowerCase();

  const standardBySize = (size: "10" | "15" | "20" | "24") =>
    size === "24" ? "HCB 24 CM" : `${size}×20×40`;

  const sizeMatch = codeUpper.match(/\b(10|15|20|24)\b/) || rawLower.match(/\b(10|15|20|24)\b/);
  const matchedSize = sizeMatch?.[1] as "10" | "15" | "20" | "24" | undefined;

  if (!raw) {
    return matchedSize ? standardBySize(matchedSize) : "";
  }

  // Normalize variations like "10x20x40", "10 X 20 X 40"
  const dimMatch = rawLower.match(/^(10|15|20)\s*[x×*]\s*20\s*[x×*]\s*40$/);
  if (dimMatch) {
    return `${dimMatch[1]}×20×40`;
  }

  // Legacy placeholder strings such as "HCB 10", "HCB 10 Cm", "HCB 10 (HCB 10 Cm)", "10 cm", "10cm Hollow Concrete Block"
  const isLegacyPlaceholder =
    raw.toUpperCase() === codeUpper ||
    /^(hcb\s*)?(10|15|20|24)(\s*cm)?(\s*\(\s*(hcb\s*)?(10|15|20|24)(\s*cm)?(\s*(hollow|concrete|block|blocks))*\s*\))?(\s*(hollow|concrete|block|blocks))*\s*$/i.test(
      rawLower
    );

  if (isLegacyPlaceholder && matchedSize) {
    return standardBySize(matchedSize);
  }

  return raw;
}

export const EXPENSE_TYPES = [
  "Electricity",
  "Fuel",
  "Transport",
  "Machine Maintenance",
  "Machine Repair",
  "Office & Administration",
  "Rent",
  "Water",
  "% of VAT",
  "Other",
] as const;

export const EXPENSE_CATEGORIES = EXPENSE_TYPES;

export const PAYMENT_METHODS = ["Cash", "Transfer"] as const;

export const LOADING_STATUSES = ["Loaded by Labour", "Not Loaded by Labour"] as const;

// Unit conversions:
// 1 Quintal = 2 Bags (100kg = 2 x 50kg bags)
// 1 Bag = 0.5 Quintals (50kg = 0.5 Quintal)
export function quintalToBags(quintal: number): number {
  return Number(quintal) * 2;
}

export function bagsToQuintal(bags: number): number {
  return Number(bags) * 0.5;
}
