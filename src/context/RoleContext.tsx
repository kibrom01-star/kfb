import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ShieldCheck, Wallet, Lock, X } from "lucide-react";
import maleManagerAvatarImg from "../assets/images/avatar_male_manager_1797629694860.jpg";
import femaleCashierAvatarImg from "../assets/images/avatar_manager_profile_1797628257040.jpg";

export type UserRole = "manager" | "cashier";

export interface RoleMeta {
  id: UserRole;
  label: string;
  shortDesc: string;
  allowedSummary: string;
  rank: number;
}

export type ModuleAreaId =
  | "dashboard"
  | "orders"
  | "dispatches"
  | "production"
  | "machines"
  | "hcb_stock"
  | "sales"
  | "proforma"
  | "letters"
  | "customers"
  | "material_purchase"
  | "pumice_purchase"
  | "material_stock"
  | "receipts_payments"
  | "expenses"
  | "tax_ledger"
  | "cement_other_use"
  | "labour_payment"
  | "price_calculator"
  | "reports"
  | "bank_statement"
  | "settings";

export type ModuleAreaGroup =
  | "Overview"
  | "Operations & Materials"
  | "Finance & Insights"
  | "System";

export interface ModuleAreaMeta {
  id: ModuleAreaId;
  label: string;
  description: string;
  group: ModuleAreaGroup;
  routes: string[];
  defaultCashier: boolean;
}

export const MODULE_AREAS: ModuleAreaMeta[] = [
  // Overview
  {
    id: "dashboard",
    label: "Dashboard",
    description: "Main KPI overview, quick actions & trend charts",
    group: "Overview",
    routes: ["/", "/dashboard"],
    defaultCashier: true,
  },

  // Operations & Materials
  {
    id: "orders",
    label: "Orders",
    description: "Customer orders and quote management",
    group: "Operations & Materials",
    routes: ["/orders", "/orders-manage"],
    defaultCashier: true,
  },
  {
    id: "dispatches",
    label: "Dispatches",
    description: "Delivery dispatch records and tracking",
    group: "Operations & Materials",
    routes: ["/dispatches"],
    defaultCashier: true,
  },
  {
    id: "production",
    label: "Production",
    description: "Daily block production entries and batches",
    group: "Operations & Materials",
    routes: ["/production"],
    defaultCashier: true,
  },
  {
    id: "machines",
    label: "Machines",
    description: "Machine tracking, maintenance & output logs",
    group: "Operations & Materials",
    routes: ["/machines"],
    defaultCashier: true,
  },
  {
    id: "hcb_stock",
    label: "HCB Stock",
    description: "Finished hollow block stock levels & adjustments",
    group: "Operations & Materials",
    routes: ["/hcb-stock"],
    defaultCashier: true,
  },
  {
    id: "sales",
    label: "Sales",
    description: "Record and manage daily sales & receipts",
    group: "Operations & Materials",
    routes: ["/sales"],
    defaultCashier: true,
  },
  {
    id: "proforma",
    label: "Proforma",
    description: "Create, edit and print proforma invoices",
    group: "Operations & Materials",
    routes: ["/proforma"],
    defaultCashier: true,
  },
  {
    id: "letters",
    label: "Official Letters",
    description: "Generate and manage official & aging letters",
    group: "Operations & Materials",
    routes: ["/letters"],
    defaultCashier: false,
  },
  {
    id: "customers",
    label: "Customers",
    description: "Customer directory, balances & ledger history",
    group: "Operations & Materials",
    routes: ["/customers", "/customer-ledger"],
    defaultCashier: true,
  },
  {
    id: "material_purchase",
    label: "Material Purchase",
    description: "Cement and raw material purchase records",
    group: "Operations & Materials",
    routes: ["/material-purchase"],
    defaultCashier: true,
  },
  {
    id: "pumice_purchase",
    label: "Pumice Purchase",
    description: "Pumice intake, deliveries & supplier entries",
    group: "Operations & Materials",
    routes: ["/pumice-purchase"],
    defaultCashier: true,
  },

  // Finance & Insights
  {
    id: "material_stock",
    label: "Material Stock",
    description: "Cement, pumice and raw material inventory",
    group: "Finance & Insights",
    routes: ["/material-stock"],
    defaultCashier: true,
  },
  {
    id: "receipts_payments",
    label: "Rec & Pay",
    description: "Cash receipts and supplier/customer payments",
    group: "Finance & Insights",
    routes: ["/receipts-payments"],
    defaultCashier: true,
  },
  {
    id: "expenses",
    label: "Expenses",
    description: "Daily factory operating expense entries",
    group: "Finance & Insights",
    routes: ["/expenses"],
    defaultCashier: true,
  },
  {
    id: "tax_ledger",
    label: "Tax & VAT",
    description: "Tax and VAT declarations ledger",
    group: "Finance & Insights",
    routes: ["/tax-ledger"],
    defaultCashier: false,
  },
  {
    id: "cement_other_use",
    label: "Cement Other Use",
    description: "Non-production cement usage records",
    group: "Finance & Insights",
    routes: ["/cement-other-use"],
    defaultCashier: true,
  },
  {
    id: "labour_payment",
    label: "Labour Payment",
    description: "Labour wages, rates and payout records",
    group: "Finance & Insights",
    routes: ["/labour-payment", "/labour-rates"],
    defaultCashier: true,
  },
  {
    id: "price_calculator",
    label: "Price Calculator",
    description: "Unit cost, mix ratio and pricing calculator",
    group: "Finance & Insights",
    routes: ["/price-calculator"],
    defaultCashier: true,
  },
  {
    id: "reports",
    label: "Reports",
    description: "Weekly, monthly, term & yearly financial reports",
    group: "Finance & Insights",
    routes: ["/reports", "/weekly-report", "/monthly-report", "/term-report", "/yearly-report"],
    defaultCashier: false,
  },
  {
    id: "bank_statement",
    label: "Bank Statement",
    description: "Bank account transactions and statements",
    group: "Finance & Insights",
    routes: ["/bank-statement"],
    defaultCashier: false,
  },

  // System
  {
    id: "settings",
    label: "Settings",
    description: "App preferences, company info & staff settings",
    group: "System",
    routes: ["/settings"],
    defaultCashier: true,
  },
];

export type CashierModuleAccess = Record<ModuleAreaId, boolean>;

export const DEFAULT_CASHIER_MODULES: CashierModuleAccess = MODULE_AREAS.reduce(
  (acc, area) => {
    acc[area.id] = area.defaultCashier;
    return acc;
  },
  {} as CashierModuleAccess
);

export const ROLE_DEFINITIONS: Record<UserRole, RoleMeta> = {
  manager: {
    id: "manager",
    label: "Manager",
    shortDesc: "Full access to all modules, backups, deletes & security PIN",
    allowedSummary:
      "All screens, financial reports, official letters, tax ledger, bank statements, backups, deletes & Manager PIN",
    rank: 2,
  },
  cashier: {
    id: "cashier",
    label: "Cashier",
    shortDesc: "Instant access (no PIN) to assigned factory pages",
    allowedSummary:
      "No PIN required. Standard daily access based on assigned permissions.",
    rank: 1,
  },
};

export type RolePermission =
  | "settings"
  | "bank_statement"
  | "tax_ledger"
  | "reports"
  | "finance_entry"
  | "materials_purchase"
  | "destructive_actions"
  | "backup_restore";

const ACTIVE_ROLE_KEY = "app_active_role_v1";
const LEGACY_ROLE_PINS_KEY = "app_role_pins_v1";
const CASHIER_MODULES_KEY = "app_cashier_modules_v1";

interface RoleContextValue {
  role: UserRole;
  roleMeta: RoleMeta;
  cashierModules: CashierModuleAccess;
  setRole: (next: UserRole) => void;
  setCashierModuleAccess: (moduleId: ModuleAreaId, enabled: boolean) => void;
  resetCashierModules: () => void;
  canAccessRoute: (pathname: string) => boolean;
  can: (permission: RolePermission) => boolean;
  switcherOpen: boolean;
  openSwitcher: () => void;
  closeSwitcher: () => void;
}

const RoleContext = createContext<RoleContextValue | null>(null);

const LEGACY_GROUP_MAP: Record<string, ModuleAreaId[]> = {
  orders_dispatches: ["orders", "dispatches"],
  production_stock: ["production", "machines", "hcb_stock"],
  sales_customers: ["sales", "proforma", "customers"],
  official_letters: ["letters"],
  materials_pumice: ["material_purchase", "pumice_purchase", "material_stock"],
  finance_operations: [
    "expenses",
    "receipts_payments",
    "cement_other_use",
    "labour_payment",
    "price_calculator",
  ],
  reports_insights: ["reports"],
  tax_bank: ["tax_ledger", "bank_statement"],
  roles_settings: ["settings"],
};

function loadStoredCashierModules(): CashierModuleAccess {
  try {
    const raw = localStorage.getItem(CASHIER_MODULES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const merged: CashierModuleAccess = { ...DEFAULT_CASHIER_MODULES };
      // Apply legacy group values as fallback for devices upgrading from grouped permissions
      for (const [legacyKey, pageIds] of Object.entries(LEGACY_GROUP_MAP)) {
        if (typeof parsed?.[legacyKey] === "boolean") {
          for (const pageId of pageIds) {
            merged[pageId] = parsed[legacyKey] as boolean;
          }
        }
      }
      // Per-page flags always take precedence over legacy group flags
      for (const area of MODULE_AREAS) {
        if (typeof parsed?.[area.id] === "boolean") {
          merged[area.id] = parsed[area.id] as boolean;
        }
      }
      return merged;
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_CASHIER_MODULES };
}

export function RoleProvider({ children }: { children: React.ReactNode }) {
  // Always start on Cashier when launching the app; Manager unlocks per-session via PIN
  const [role, setRoleState] = useState<UserRole>("cashier");
  const [cashierModules, setCashierModules] = useState<CashierModuleAccess>(
    loadStoredCashierModules
  );
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // Ensure no legacy Cashier PIN or persisted active Manager session forces auto-login on startup
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_ROLE_PINS_KEY);
      localStorage.removeItem(ACTIVE_ROLE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CASHIER_MODULES_KEY, JSON.stringify(cashierModules));
    } catch {
      // ignore storage errors
    }
  }, [cashierModules]);

  const setRole = useCallback((next: UserRole) => {
    setRoleState(next);
  }, []);

  const setCashierModuleAccess = useCallback(
    (moduleId: ModuleAreaId, enabled: boolean) => {
      if (role !== "manager") return;
      setCashierModules((prev) => ({
        ...prev,
        [moduleId]: enabled,
      }));
    },
    [role]
  );

  const resetCashierModules = useCallback(() => {
    if (role !== "manager") return;
    setCashierModules({ ...DEFAULT_CASHIER_MODULES });
  }, [role]);

  const allowedCashierRoutes = useMemo(() => {
    const routes = new Set<string>();
    for (const area of MODULE_AREAS) {
      if (cashierModules[area.id]) {
        for (const r of area.routes) routes.add(r);
      }
    }
    return routes;
  }, [cashierModules]);

  const canAccessRoute = useCallback(
    (pathname: string) => {
      if (role === "manager") return true;
      const cleanPath = (pathname || "/").split("?")[0].replace(/\/+$/, "") || "/";
      return allowedCashierRoutes.has(cleanPath);
    },
    [role, allowedCashierRoutes]
  );

  const can = useCallback(
    (permission: RolePermission) => {
      if (role === "manager") return true;
      switch (permission) {
        case "settings":
          return cashierModules.settings;
        case "finance_entry":
          return (
            cashierModules.expenses ||
            cashierModules.receipts_payments ||
            cashierModules.cement_other_use ||
            cashierModules.labour_payment ||
            cashierModules.price_calculator
          );
        case "materials_purchase":
          return cashierModules.material_purchase || cashierModules.pumice_purchase;
        case "reports":
          return cashierModules.reports;
        case "tax_ledger":
          return cashierModules.tax_ledger;
        case "bank_statement":
          return cashierModules.bank_statement;
        case "destructive_actions":
        case "backup_restore":
          return false;
        default:
          return false;
      }
    },
    [role, cashierModules]
  );

  const openSwitcher = useCallback(() => setSwitcherOpen(true), []);
  const closeSwitcher = useCallback(() => setSwitcherOpen(false), []);

  const value = useMemo<RoleContextValue>(
    () => ({
      role,
      roleMeta: ROLE_DEFINITIONS[role],
      cashierModules,
      setRole,
      setCashierModuleAccess,
      resetCashierModules,
      canAccessRoute,
      can,
      switcherOpen,
      openSwitcher,
      closeSwitcher,
    }),
    [
      role,
      cashierModules,
      setRole,
      setCashierModuleAccess,
      resetCashierModules,
      canAccessRoute,
      can,
      switcherOpen,
      openSwitcher,
      closeSwitcher,
    ]
  );

  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useRole(): RoleContextValue {
  const ctx = useContext(RoleContext);
  if (!ctx) {
    throw new Error("useRole must be used within a RoleProvider");
  }
  return ctx;
}

export function RoleIcon({ role, className = "w-4 h-4" }: { role: UserRole; className?: string }) {
  if (role === "manager") return <ShieldCheck className={className} aria-hidden="true" />;
  return <Wallet className={className} aria-hidden="true" />;
}

export function getRoleAvatarSrc(role: UserRole): string {
  return role === "manager" ? maleManagerAvatarImg : femaleCashierAvatarImg;
}

export function RoleAvatar({
  role,
  name,
  className = "w-9 h-9",
}: {
  role: UserRole;
  name?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = getRoleAvatarSrc(role);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanName = (name || "").trim();
  const initial = cleanName
    ? cleanName.charAt(0).toUpperCase()
    : role === "manager"
    ? "M"
    : "C";

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 bg-slate-900 text-white font-bold select-none ${className}`}
    >
      {!failed ? (
        <img
          src={src}
          alt={cleanName ? `${cleanName} (${ROLE_DEFINITIONS[role].label})` : `${ROLE_DEFINITIONS[role].label} profile`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="text-xs leading-none">{initial}</span>
      )}
    </span>
  );
}

interface RoleSwitcherModalProps {
  open: boolean;
  ownerPin?: string;
  managerName?: string;
  cashierName?: string;
  onClose: () => void;
}

export function RoleSwitcherModal({
  open,
  ownerPin,
  managerName,
  cashierName,
  onClose,
}: RoleSwitcherModalProps) {
  const { role, setRole } = useRole();
  const [pendingManager, setPendingManager] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const cleanManagerPin = (ownerPin || "").trim();

  useEffect(() => {
    if (open) {
      setPendingManager(false);
      setPinInput("");
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSelectRole = (target: UserRole) => {
    if (target === role) {
      onClose();
      return;
    }
    // Cashier NEVER requires a PIN
    if (target === "cashier" || !cleanManagerPin) {
      setRole(target);
      onClose();
      return;
    }
    setPendingManager(true);
    setPinInput("");
    setError(null);
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() !== cleanManagerPin) {
      setError("Incorrect Manager PIN.");
      return;
    }
    setRole("manager");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/35 backdrop-blur-sm print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="glass-popup w-full max-w-md text-slate-900 p-5 space-y-4"
        role="dialog"
        aria-modal="true"
        aria-label="Switch staff role"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-900/10">
          <div>
            <h3 className="text-base font-bold tracking-tight text-slate-900">
              {pendingManager ? "Enter Manager PIN" : "Switch Active Role"}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {pendingManager
                ? "Unlock Manager access on this device."
                : "Switch between Manager and Cashier. Cashier never requires a PIN."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/70 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {pendingManager ? (
          <form onSubmit={handlePinSubmit} className="space-y-3.5">
            <div>
              <label className="app-label" htmlFor="role-pin-input">
                Manager Security PIN
              </label>
              <input
                id="role-pin-input"
                type="password"
                autoFocus
                autoComplete="off"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter PIN..."
                className="app-input font-mono font-semibold"
              />
              {error && <p className="text-xs font-medium text-rose-600 mt-1.5">{error}</p>}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-900/8">
              <button
                type="button"
                onClick={() => {
                  setPendingManager(false);
                  setError(null);
                }}
                className="app-btn app-btn-outline cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                className="glass-btn-primary cursor-pointer"
              >
                Unlock Manager
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-2.5">
            {(["manager", "cashier"] as UserRole[]).map((id) => {
              const meta = ROLE_DEFINITIONS[id];
              const isActive = role === id;
              const needsPin = id === "manager" && Boolean(cleanManagerPin) && role !== "manager";
              const staffName = (id === "manager" ? managerName : cashierName)?.trim();
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectRole(id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 min-h-[56px] ${
                    isActive
                      ? "bg-slate-900/92 border-white/15 text-white shadow-lg"
                      : "bg-white/60 border-white/85 hover:bg-white/90 text-slate-900 shadow-sm"
                  }`}
                >
                  <RoleAvatar
                    role={id}
                    name={staffName}
                    className={`w-10 h-10 mt-0.5 border ${
                      isActive ? "border-white/35" : "border-slate-900/15"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold truncate">
                        {staffName ? `${staffName} · ${meta.label}` : meta.label}
                      </span>
                      <span
                        className={`text-[11px] font-medium inline-flex items-center gap-1 shrink-0 ${
                          isActive ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        {isActive ? (
                          "Active"
                        ) : needsPin ? (
                          <>
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            <span>PIN required</span>
                          </>
                        ) : id === "cashier" ? (
                          "No PIN"
                        ) : (
                          "Switch"
                        )}
                      </span>
                    </div>
                    <p
                      className={`text-xs mt-0.5 leading-snug ${
                        isActive ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      {meta.shortDesc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
