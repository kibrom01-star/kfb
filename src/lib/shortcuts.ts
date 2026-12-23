import { useEffect, useRef, useState } from "react";

export const APP_SHORTCUT_NEW_EVENT = "app:shortcut-new";
export const APP_SHORTCUT_CALCULATOR_EVENT = "app:shortcut-calculator";
export const APP_SHORTCUTS_UPDATED_EVENT = "app:shortcuts-updated";
const PENDING_NEW_SHORTCUT_KEY = "app_pending_shortcut_new";
const CUSTOM_SHORTCUTS_STORAGE_KEY = "app_custom_shortcuts_v1";

export interface ShortcutCombo {
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  code: string;
  keyLabel: string;
}

export type ShortcutCategory = "action" | "nav_ops" | "nav_more";

export interface ShortcutDefinition {
  id: string;
  category: ShortcutCategory;
  label: string;
  description: string;
  route?: string;
  defaultCombo: ShortcutCombo;
  secondaryAlias?: string;
}

export interface ResolvedShortcutBinding extends ShortcutDefinition {
  combo: ShortcutCombo;
  isCustom: boolean;
}

const combo = (
  code: string,
  keyLabel: string,
  mods: Partial<Pick<ShortcutCombo, "altKey" | "ctrlKey" | "shiftKey" | "metaKey">> = { altKey: true }
): ShortcutCombo => ({
  altKey: Boolean(mods.altKey),
  ctrlKey: Boolean(mods.ctrlKey),
  shiftKey: Boolean(mods.shiftKey),
  metaKey: Boolean(mods.metaKey),
  code,
  keyLabel,
});

export const DEFAULT_SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  // Actions
  {
    id: "action.new",
    category: "action",
    label: "New Record / Entry",
    description: "Opens New Sale, New Order, Proforma, Production, Purchase, Customer, or Expense on the active page.",
    defaultCombo: combo("KeyN", "N"),
  },
  {
    id: "action.search",
    category: "action",
    label: "Focus Search",
    description: "Jumps directly to the search or filter box on the active screen.",
    defaultCombo: combo("Slash", "/"),
    secondaryAlias: "Ctrl+K or /",
  },
  {
    id: "action.print",
    category: "action",
    label: "Print Document",
    description: "Prints an open invoice, statement, proforma, or active report.",
    defaultCombo: combo("KeyP", "P"),
  },
  {
    id: "action.alerts",
    category: "action",
    label: "Toggle Alerts",
    description: "Opens or closes the Stock & Credit Alert notifications center.",
    defaultCombo: combo("KeyA", "A"),
  },
  {
    id: "action.help",
    category: "action",
    label: "Keyboard Shortcuts Guide",
    description: "Opens or closes the Keyboard Shortcuts & Customization dialog.",
    defaultCombo: combo("KeyH", "H"),
    secondaryAlias: "? outside inputs",
  },
  {
    id: "action.calculator",
    category: "action",
    label: "Floating Calculator",
    description: "Opens or minimizes the draggable floating calculator from anywhere.",
    defaultCombo: combo("KeyK", "K"),
  },
  {
    id: "action.switch_person",
    category: "action",
    label: "Switch Person / Role",
    description: "Opens or closes the switcher to change between Manager and Cashier.",
    defaultCombo: combo("KeyQ", "Q"),
  },

  // Quick Navigation — Operations
  {
    id: "nav.dashboard",
    category: "nav_ops",
    label: "Dashboard",
    description: "Overview & daily metrics",
    route: "/dashboard",
    defaultCombo: combo("KeyD", "D"),
    secondaryAlias: "Alt+1",
  },
  {
    id: "nav.sales",
    category: "nav_ops",
    label: "Sales",
    description: "Direct counter sales & receipts",
    route: "/sales",
    defaultCombo: combo("KeyS", "S"),
    secondaryAlias: "Alt+2",
  },
  {
    id: "nav.orders",
    category: "nav_ops",
    label: "Orders & Dispatch",
    description: "Orders & truck trips",
    route: "/orders",
    defaultCombo: combo("KeyO", "O"),
    secondaryAlias: "Alt+3",
  },
  {
    id: "nav.proforma",
    category: "nav_ops",
    label: "Proforma Invoices",
    description: "Formal customer quotations",
    route: "/proforma",
    defaultCombo: combo("KeyF", "F"),
    secondaryAlias: "Alt+4",
  },
  {
    id: "nav.production",
    category: "nav_ops",
    label: "Production",
    description: "Daily machine block production",
    route: "/production",
    defaultCombo: combo("KeyB", "B"),
    secondaryAlias: "Alt+7",
  },
  {
    id: "nav.hcb_stock",
    category: "nav_ops",
    label: "HCB Stock",
    description: "Yard stock by block type",
    route: "/hcb-stock",
    defaultCombo: combo("KeyI", "I"),
  },
  {
    id: "nav.customers",
    category: "nav_ops",
    label: "Customers",
    description: "Customer ledger & balances",
    route: "/customers",
    defaultCombo: combo("KeyC", "C"),
  },

  // Quick Navigation — Materials, Finance & System
  {
    id: "nav.material_purchase",
    category: "nav_more",
    label: "Material Purchase",
    description: "Cement, chemical & supplier ledger",
    route: "/material-purchase",
    defaultCombo: combo("KeyM", "M"),
    secondaryAlias: "Alt+5",
  },
  {
    id: "nav.pumice_purchase",
    category: "nav_more",
    label: "Pumice Purchase",
    description: "Truck trips, drivers & quarry ledger",
    route: "/pumice-purchase",
    defaultCombo: combo("KeyU", "U"),
    secondaryAlias: "Alt+6",
  },
  {
    id: "nav.material_stock",
    category: "nav_more",
    label: "Material Stock",
    description: "Cement stock balance",
    route: "/material-stock",
    defaultCombo: combo("KeyT", "T"),
  },
  {
    id: "nav.expenses",
    category: "nav_more",
    label: "Expenses",
    description: "Daily plant expenses",
    route: "/expenses",
    defaultCombo: combo("KeyE", "E"),
    secondaryAlias: "Alt+8",
  },
  {
    id: "nav.labour",
    category: "nav_more",
    label: "Labour Payment",
    description: "Weekly payroll & piece rates",
    route: "/labour-payment",
    defaultCombo: combo("KeyL", "L"),
  },
  {
    id: "nav.weekly_report",
    category: "nav_more",
    label: "Weekly Report",
    description: "Weekly P&L, unit ratios & activity",
    route: "/reports?period=weekly",
    defaultCombo: combo("KeyW", "W"),
  },
  {
    id: "nav.reports",
    category: "nav_more",
    label: "Financial Reports",
    description: "Totals, margins & summaries",
    route: "/reports",
    defaultCombo: combo("KeyR", "R"),
    secondaryAlias: "Alt+9",
  },
  {
    id: "nav.settings",
    category: "nav_more",
    label: "Settings",
    description: "Company profile, shortcuts & backup",
    route: "/settings",
    defaultCombo: combo("Comma", ","),
  },
];

// Secondary Alt+Digit aliases when not assigned to another custom shortcut
export const DIGIT_NAV_ALIASES: Record<string, string> = {
  Digit1: "/dashboard",
  Digit2: "/sales",
  Digit3: "/orders",
  Digit4: "/proforma",
  Digit5: "/material-purchase",
  Digit6: "/pumice-purchase",
  Digit7: "/production",
  Digit8: "/expenses",
  Digit9: "/reports",
};

export const SHORTCUT_CATEGORY_TITLES: Record<ShortcutCategory, string> = {
  action: "Actions & Forms",
  nav_ops: "Quick Navigation — Operations",
  nav_more: "Quick Navigation — Materials, Finance & System",
};

export function loadCustomShortcuts(): Record<string, ShortcutCombo> {
  try {
    const raw = localStorage.getItem(CUSTOM_SHORTCUTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCustomShortcuts(overrides: Record<string, ShortcutCombo>) {
  try {
    if (Object.keys(overrides).length === 0) {
      localStorage.removeItem(CUSTOM_SHORTCUTS_STORAGE_KEY);
    } else {
      localStorage.setItem(CUSTOM_SHORTCUTS_STORAGE_KEY, JSON.stringify(overrides));
    }
    window.dispatchEvent(new CustomEvent(APP_SHORTCUTS_UPDATED_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function getResolvedShortcuts(): ResolvedShortcutBinding[] {
  const overrides = loadCustomShortcuts();
  return DEFAULT_SHORTCUT_DEFINITIONS.map((def) => {
    const custom = overrides[def.id];
    const resolvedCombo = custom && custom.code ? custom : def.defaultCombo;
    const isCustom = Boolean(custom && custom.code && !combosEqual(custom, def.defaultCombo));
    return {
      ...def,
      combo: resolvedCombo,
      isCustom,
    };
  });
}

export function combosEqual(a: ShortcutCombo, b: ShortcutCombo): boolean {
  return (
    Boolean(a.altKey) === Boolean(b.altKey) &&
    Boolean(a.ctrlKey) === Boolean(b.ctrlKey) &&
    Boolean(a.shiftKey) === Boolean(b.shiftKey) &&
    Boolean(a.metaKey) === Boolean(b.metaKey) &&
    a.code === b.code
  );
}

export function updateShortcutBinding(id: string, nextCombo: ShortcutCombo) {
  const def = DEFAULT_SHORTCUT_DEFINITIONS.find((d) => d.id === id);
  if (!def) return;
  const overrides = loadCustomShortcuts();
  if (combosEqual(nextCombo, def.defaultCombo)) {
    delete overrides[id];
  } else {
    overrides[id] = nextCombo;
  }
  saveCustomShortcuts(overrides);
}

export function swapOrReplaceShortcutBinding(
  targetId: string,
  nextCombo: ShortcutCombo,
  conflictId: string
) {
  const overrides = loadCustomShortcuts();
  const targetDef = DEFAULT_SHORTCUT_DEFINITIONS.find((d) => d.id === targetId);
  const conflictDef = DEFAULT_SHORTCUT_DEFINITIONS.find((d) => d.id === conflictId);
  if (!targetDef || !conflictDef) return;

  const previousTargetCombo = overrides[targetId] || targetDef.defaultCombo;

  if (combosEqual(nextCombo, targetDef.defaultCombo)) {
    delete overrides[targetId];
  } else {
    overrides[targetId] = nextCombo;
  }

  // Give the displaced shortcut the old combo cleanly (swap)
  if (combosEqual(previousTargetCombo, conflictDef.defaultCombo)) {
    delete overrides[conflictId];
  } else {
    overrides[conflictId] = previousTargetCombo;
  }

  saveCustomShortcuts(overrides);
}

export function resetShortcutBinding(id: string) {
  const overrides = loadCustomShortcuts();
  if (overrides[id]) {
    delete overrides[id];
    saveCustomShortcuts(overrides);
  }
}

export function resetAllShortcuts() {
  saveCustomShortcuts({});
}

export function findConflictingBinding(
  bindings: ResolvedShortcutBinding[],
  targetId: string,
  candidate: ShortcutCombo
): ResolvedShortcutBinding | undefined {
  return bindings.find((b) => b.id !== targetId && combosEqual(b.combo, candidate));
}

export function formatComboKeys(c: ShortcutCombo): string[] {
  const keys: string[] = [];
  if (c.ctrlKey) keys.push("Ctrl");
  if (c.metaKey) keys.push("Meta");
  if (c.altKey) keys.push("Alt");
  if (c.shiftKey) keys.push("Shift");
  keys.push(c.keyLabel);
  return keys;
}

export function formatComboLabel(c: ShortcutCombo): string {
  return formatComboKeys(c).join("+");
}

function getNiceKeyLabel(e: KeyboardEvent): string {
  const { code, key } = e;
  if (code.startsWith("Key")) return code.slice(3).toUpperCase();
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return code.slice(6);
  if (/^F\d{1,2}$/i.test(code)) return code.toUpperCase();
  const specialMap: Record<string, string> = {
    Slash: "/",
    Backslash: "\\",
    Comma: ",",
    Period: ".",
    Semicolon: ";",
    Quote: "'",
    BracketLeft: "[",
    BracketRight: "]",
    Minus: "-",
    Equal: "=",
    Space: "Space",
    Enter: "Enter",
    Backspace: "Backspace",
  };
  if (specialMap[code]) return specialMap[code];
  if (key && key.length === 1) return key.toUpperCase();
  return code || key;
}

export function eventToShortcutCombo(e: KeyboardEvent): ShortcutCombo | null {
  const ignoredCodes = new Set([
    "AltLeft",
    "AltRight",
    "ControlLeft",
    "ControlRight",
    "ShiftLeft",
    "ShiftRight",
    "MetaLeft",
    "MetaRight",
    "Escape",
    "Tab",
    "CapsLock",
  ]);
  if (!e.code || ignoredCodes.has(e.code)) return null;

  const hasModifier = e.altKey || e.ctrlKey || e.metaKey;
  const isFunctionKey = /^F\d{1,2}$/i.test(e.code);

  // Require Alt/Ctrl/Meta or a Function key (F1-F12) so regular typing stays conflict-free
  if (!hasModifier && !isFunctionKey) return null;

  return {
    altKey: e.altKey,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    code: e.code,
    keyLabel: getNiceKeyLabel(e),
  };
}

export function matchesShortcutCombo(
  e: KeyboardEvent,
  target: ShortcutCombo,
  isEditable: boolean
): boolean {
  const isModifierless = !target.altKey && !target.ctrlKey && !target.metaKey;
  const isFunctionKey = /^F\d{1,2}$/i.test(target.code);
  if (isModifierless && !isFunctionKey && isEditable) return false;

  return (
    Boolean(e.altKey) === Boolean(target.altKey) &&
    Boolean(e.ctrlKey) === Boolean(target.ctrlKey) &&
    Boolean(e.shiftKey) === Boolean(target.shiftKey) &&
    Boolean(e.metaKey) === Boolean(target.metaKey) &&
    e.code === target.code
  );
}

export function useShortcutsConfig() {
  const [bindings, setBindings] = useState<ResolvedShortcutBinding[]>(() => getResolvedShortcuts());

  useEffect(() => {
    const sync = () => setBindings(getResolvedShortcuts());
    window.addEventListener(APP_SHORTCUTS_UPDATED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(APP_SHORTCUTS_UPDATED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const getById = (id: string) => bindings.find((b) => b.id === id);
  const getHintForRoute = (route: string) => {
    const found = bindings.find((b) => b.route === route);
    return found ? formatComboLabel(found.combo) : "";
  };
  const getHintForAction = (actionId: string) => {
    const found = bindings.find((b) => b.id === actionId);
    return found ? formatComboLabel(found.combo) : "";
  };

  return {
    bindings,
    hasCustomBindings: bindings.some((b) => b.isCustom),
    getById,
    getHintForRoute,
    getHintForAction,
    updateShortcutBinding,
    swapOrReplaceShortcutBinding,
    resetShortcutBinding,
    resetAllShortcuts,
  };
}

export function markPendingNewShortcut() {
  try {
    sessionStorage.setItem(PENDING_NEW_SHORTCUT_KEY, String(Date.now()));
  } catch {
    // ignore storage restriction
  }
}

function consumePendingNewShortcut(): boolean {
  try {
    const raw = sessionStorage.getItem(PENDING_NEW_SHORTCUT_KEY);
    if (!raw) return false;
    sessionStorage.removeItem(PENDING_NEW_SHORTCUT_KEY);
    const ts = Number(raw);
    return !Number.isNaN(ts) && Date.now() - ts < 3500;
  } catch {
    return false;
  }
}

export function useShortcutNew(handler: () => void, enabled = true) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;

    if (consumePendingNewShortcut()) {
      const timer = setTimeout(() => {
        if (!document.querySelector(".glass-popup")) {
          handlerRef.current();
        }
      }, 40);
      return () => clearTimeout(timer);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const onNew = (e: Event) => {
      if (document.querySelector(".glass-popup")) return;
      e.preventDefault();
      handlerRef.current();
    };

    window.addEventListener(APP_SHORTCUT_NEW_EVENT, onNew);
    return () => window.removeEventListener(APP_SHORTCUT_NEW_EVENT, onNew);
  }, [enabled]);
}
