import React, { useState, useEffect, useRef } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRightLeft,
  BarChart3,
  Bell,
  Boxes,
  Calculator,
  ChevronRight,
  Cloud,
  Cog,
  CreditCard,
  Eye,
  EyeOff,
  Factory,
  FileSpreadsheet,
  FileText,
  HardHat,
  Home,
  Keyboard,
  Landmark,
  Layers,
  Lock,
  Mail,
  Menu,
  Package,
  PanelLeft,
  PanelRight,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Brand } from "../common/Brand";
import { PWAInstallButton, OfflineIndicator } from "../common/PWAInstallButton";
import { KeyboardShortcutsModal } from "../common/KeyboardShortcutsModal";
import { FloatingCalculator } from "../common/FloatingCalculator";
import { TopBarSearch } from "./TopBarSearch";
import { LiquidGlassTabBar } from "@/components/ui/liquid-glass-tab-bar";
import { useData } from "../../context/DataContext";
import { RoleAvatar, RoleIcon, RoleSwitcherModal, useRole } from "../../context/RoleContext";
import {
  cn,
  formatDateWithDay,
  todayISO,
  toggleAmountsHidden,
  useAmountsHidden,
} from "../../lib/format";
import { getCompanyPrintDetails } from "../../lib/constants";
import {
  APP_THEME_CHANGE_EVENT,
  DESKTOP_MEDIA_QUERY,
  applyAppTheme,
  getCurrentDeviceProfile,
  getStoredDeviceTheme,
  type AppTheme,
} from "../../lib/theme";
import {
  DIGIT_NAV_ALIASES,
  APP_SHORTCUT_CALCULATOR_EVENT,
  APP_SHORTCUT_NEW_EVENT,
  markPendingNewShortcut,
  matchesShortcutCombo,
  useShortcutsConfig,
} from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_CHANGED_EVENT,
  getRecoverableModalDrafts,
  type DraftEnvelope,
} from "../../lib/draftStorage";
import { APP_VERSION_LABEL } from "../../lib/version";
import {
  APP_BACKUP_STATUS_CHANGED_EVENT,
  getBackupReminderStatus,
  recordBackupCompleted,
  snoozeBackupReminder,
} from "../../lib/backupExtras";
import { notifySuccess } from "../../lib/notify";

const ROUTE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/dashboard": "Dashboard",
  "/orders": "Orders & Dispatch",
  "/orders-manage": "Orders & Dispatch",
  "/dispatches": "Dispatches",
  "/production": "Production",
  "/machines": "Machines",
  "/hcb-stock": "HCB Stock",
  "/sales": "Sales",
  "/proforma": "Proforma Invoice",
  "/letters": "Official Letters",
  "/customers": "Customer Ledger",
  "/customer-ledger": "Customer Ledger",
  "/material-purchase": "Material Purchase",
  "/pumice-purchase": "Pumice Purchase",
  "/material-stock": "Material Stock",
  "/expenses": "Expenses",
  "/receipts-payments": "Rec & Pay",
  "/tax-ledger": "Tax & VAT Ledger",
  "/cement-other-use": "Cement Other Use",
  "/labour-payment": "Labour Payment",
  "/labour-rates": "Labour & Wages",
  "/reports": "Reports",
  "/bank-statement": "Bank Statement",
  "/price-calculator": "Price Calculator",
  "/settings": "Settings",
};

interface LayoutProps {
  children: React.ReactNode;
}

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{
    className?: string;
    strokeWidth?: number;
    "aria-hidden"?: boolean | "true" | "false";
    "data-keep-icon"?: string;
  }>;
  end?: boolean;
  meta?: string;
  versionText?: string;
}

interface NavSection {
  group: string;
  items: NavItem[];
}

function useAnimatedDisclosure(durationMs = 200) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(id);
    }
    setVisible(false);
    const timer = setTimeout(() => setMounted(false), durationMs);
    return () => clearTimeout(timer);
  }, [open, durationMs]);

  return { open, mounted, visible, setOpen };
}

const SIDEBAR_WIDTH_KEY = "app_floating_sidebar_width_v1";
const SIDEBAR_COLLAPSED_KEY = "app_floating_sidebar_collapsed_v1";
const SIDEBAR_SIDE_KEY = "app_floating_sidebar_side_v1";
const SIDEBAR_MIN_WIDTH = 196;
const SIDEBAR_MAX_WIDTH = 300;
const SIDEBAR_DEFAULT_WIDTH = 240;

export function Layout({ children }: LayoutProps) {
  const amountsHidden = useAmountsHidden();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const parsed = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
      if (Number.isFinite(parsed) && parsed >= SIDEBAR_MIN_WIDTH && parsed <= SIDEBAR_MAX_WIDTH) {
        return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return SIDEBAR_DEFAULT_WIDTH;
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [sidebarSide, setSidebarSide] = useState<"left" | "right">(() => {
    try {
      return localStorage.getItem(SIDEBAR_SIDE_KEY) === "right" ? "right" : "left";
    } catch {
      return "left";
    }
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const resizeStateRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const [mobileTheme, setMobileTheme] = useState<AppTheme>(() => getStoredDeviceTheme("mobile"));
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const alertsMenu = useAnimatedDisclosure(200);
  const profileMenu = useAnimatedDisclosure(200);
  const alertsOpen = alertsMenu.open;
  const setAlertsOpen = alertsMenu.setOpen;
  const profileOpen = profileMenu.open;
  const setProfileOpen = profileMenu.setOpen;

  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [alertFilter, setAlertFilter] = useState<"all" | "stock" | "credit">("all");
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const mainSwipeStartRef = useRef<{ x: number; y: number; insideScroller: boolean } | null>(null);
  const drawerSwipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const {
    company,
    cementStockBags,
    cementStatus,
    systemAlerts,
    orders,
    productions,
    sales,
    materialPurchases,
    pumicePurchases,
    backupData,
    syncState,
  } = useData();

  const {
    role,
    roleMeta,
    canAccessRoute,
    can,
    switcherOpen,
    openSwitcher,
    closeSwitcher,
  } = useRole();

  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const syncProfile = () => {
      applyAppTheme(getStoredDeviceTheme(mq.matches ? "desktop" : "mobile"));
    };
    const syncStored = () => {
      setMobileTheme(getStoredDeviceTheme("mobile"));
      applyAppTheme(getStoredDeviceTheme(getCurrentDeviceProfile()));
    };

    syncProfile();
    window.addEventListener(APP_THEME_CHANGE_EVENT, syncStored);
    mq.addEventListener?.("change", syncProfile);
    return () => {
      window.removeEventListener(APP_THEME_CHANGE_EVENT, syncStored);
      mq.removeEventListener?.("change", syncProfile);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(sidebarWidth)));
    } catch {
      // ignore storage errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed));
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_SIDE_KEY, sidebarSide);
    } catch {
      // ignore storage errors
    }
  }, [sidebarSide]);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStateRef.current = { startX: e.clientX, startWidth: sidebarWidth };
    setIsResizingSidebar(true);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = resizeStateRef.current;
    if (!active) return;
    const dx = e.clientX - active.startX;
    const rawNext = sidebarSide === "left" ? active.startWidth + dx : active.startWidth - dx;
    const clamped = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, rawNext));
    setSidebarWidth(clamped);
  };

  const handleResizePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeStateRef.current) return;
    resizeStateRef.current = null;
    setIsResizingSidebar(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const [recoverableDrafts, setRecoverableDrafts] = useState<DraftEnvelope[]>(() =>
    getRecoverableModalDrafts()
  );

  const hasFactoryData =
    productions.length +
      sales.length +
      orders.length +
      materialPurchases.length +
      pumicePurchases.length >
    0;

  const [backupReminder, setBackupReminder] = useState(() =>
    getBackupReminderStatus({ hasData: hasFactoryData })
  );

  useEffect(() => {
    const refreshBackup = () => setBackupReminder(getBackupReminderStatus({ hasData: hasFactoryData }));
    refreshBackup();
    window.addEventListener(APP_BACKUP_STATUS_CHANGED_EVENT, refreshBackup);
    window.addEventListener("storage", refreshBackup);
    return () => {
      window.removeEventListener(APP_BACKUP_STATUS_CHANGED_EVENT, refreshBackup);
      window.removeEventListener("storage", refreshBackup);
    };
  }, [hasFactoryData]);

  const handleQuickBackupDownload = () => {
    const jsonStr = backupData();
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const filePrefix = (companyDisplayName || "Company").replace(/[^a-zA-Z0-9_-]+/g, "_");
    a.download = `${filePrefix}_Backup_${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    recordBackupCompleted();
    notifySuccess("Complete backup downloaded.");
  };

  useEffect(() => {
    const refreshDrafts = () => setRecoverableDrafts(getRecoverableModalDrafts());
    refreshDrafts();
    window.addEventListener(APP_DRAFTS_CHANGED_EVENT, refreshDrafts);
    window.addEventListener("storage", refreshDrafts);
    return () => {
      window.removeEventListener(APP_DRAFTS_CHANGED_EVENT, refreshDrafts);
      window.removeEventListener("storage", refreshDrafts);
    };
  }, [location.pathname]);

  const offRouteDrafts = recoverableDrafts.filter((d) => d.route !== location.pathname);

  const companyDisplayName = (company?.company_name || "").trim();
  const managerName = (company?.manager_name || "").trim();
  const cashierName = (company?.cashier_name || "").trim();
  const activeStaffName = role === "manager" ? managerName : cashierName;
  const {
    name: printCompanyName,
    phone: printCompanyPhone,
    address: printCompanyAddress,
    tin: printCompanyTin,
  } = getCompanyPrintDetails(company);

  const currentScreenTitle = ROUTE_TITLES[location.pathname] || companyDisplayName || "Dashboard";

  useEffect(() => {
    document.title = companyDisplayName || currentScreenTitle;
  }, [companyDisplayName, currentScreenTitle]);

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 8);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setAlertsOpen(false);
    setProfileOpen(false);
    setMobileSearchOpen(false);
    setDrawerOpen(false);
  }, [location.pathname, setAlertsOpen, setProfileOpen]);

  useEffect(() => {
    const handlePointerOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        alertsOpen &&
        notificationsRef.current &&
        !notificationsRef.current.contains(target) &&
        !(target instanceof Element && target.closest("[data-mobile-alerts-sheet]"))
      ) {
        setAlertsOpen(false);
      }
      if (
        profileOpen &&
        profileRef.current &&
        !profileRef.current.contains(target) &&
        !(target instanceof Element && target.closest("[data-mobile-profile-sheet]"))
      ) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerOutside);
    return () => document.removeEventListener("mousedown", handlePointerOutside);
  }, [alertsOpen, profileOpen, setAlertsOpen, setProfileOpen]);

  const {
    bindings: shortcutBindings,
    getById: getShortcutById,
    getHintForRoute,
    getHintForAction,
  } = useShortcutsConfig();

  useEffect(() => {
    const isEditableElement = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
      return Boolean(target.isContentEditable);
    };

    const focusPageSearch = () => {
      const candidates = Array.from(
        document.querySelectorAll<HTMLInputElement>(
          'main input[type="search"], main input[placeholder*="Search" i], main input[placeholder*="Filter" i]'
        )
      );
      const visible = candidates.find((el) => el.offsetParent !== null && !el.disabled);
      if (visible) {
        visible.focus();
        visible.select();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (document.querySelector('[data-shortcut-capturing="true"]')) return;
      const editable = isEditableElement(e.target);

      if (e.key === "Escape") {
        if (document.querySelector('[role="listbox"]')) return;
        if (switcherOpen) {
          e.preventDefault();
          closeSwitcher();
          return;
        }
        if (mobileSearchOpen) {
          e.preventDefault();
          setMobileSearchOpen(false);
          return;
        }
        if (profileOpen) {
          e.preventDefault();
          setProfileOpen(false);
          return;
        }
        if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
          return;
        }
        if (alertsOpen) {
          e.preventDefault();
          setAlertsOpen(false);
          return;
        }
        if (drawerOpen) {
          e.preventDefault();
          setDrawerOpen(false);
          return;
        }
        const popups = Array.from(document.querySelectorAll<HTMLElement>(".glass-popup"));
        const topPopup = popups[popups.length - 1];
        if (topPopup) {
          const buttons = Array.from(topPopup.querySelectorAll<HTMLButtonElement>("button"));
          const closeBtn = buttons.find((b) => {
            const label = (b.getAttribute("aria-label") || b.textContent || "").trim();
            return /^(close|cancel)$/i.test(label);
          });
          if (closeBtn) {
            e.preventDefault();
            closeBtn.click();
          }
        }
        return;
      }

      const helpBinding = getShortcutById("action.help");
      if (
        (helpBinding && matchesShortcutCombo(e, helpBinding.combo, editable)) ||
        (!editable && !e.altKey && !e.ctrlKey && !e.metaKey && e.key === "?")
      ) {
        e.preventDefault();
        setMobileSearchOpen(false);
        setProfileOpen(false);
        setAlertsOpen(false);
        setDrawerOpen(false);
        setShortcutsOpen((prev) => !prev);
        return;
      }

      const searchBinding = getShortcutById("action.search");
      if (
        (searchBinding && matchesShortcutCombo(e, searchBinding.combo, editable)) ||
        ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyK" || e.key.toLowerCase() === "k"))
      ) {
        e.preventDefault();
        setShortcutsOpen(false);
        setProfileOpen(false);
        setAlertsOpen(false);
        setDrawerOpen(false);
        if (window.innerWidth >= 768) {
          desktopSearchInputRef.current?.focus();
          desktopSearchInputRef.current?.select();
        } else {
          setMobileSearchOpen((prev) => !prev);
        }
        return;
      }

      if (!editable && !e.altKey && !e.ctrlKey && !e.metaKey && e.key === "/") {
        e.preventDefault();
        focusPageSearch();
        return;
      }

      const newBinding = getShortcutById("action.new");
      if (newBinding && matchesShortcutCombo(e, newBinding.combo, editable)) {
        e.preventDefault();
        if (shortcutsOpen || document.querySelector(".glass-popup")) return;
        setAlertsOpen(false);
        setProfileOpen(false);
        setDrawerOpen(false);
        const ev = new CustomEvent(APP_SHORTCUT_NEW_EVENT, { cancelable: true });
        const notHandled = window.dispatchEvent(ev);
        if (notHandled) {
          markPendingNewShortcut();
          navigate("/sales");
        }
        return;
      }

      const alertsBinding = getShortcutById("action.alerts");
      if (alertsBinding && matchesShortcutCombo(e, alertsBinding.combo, editable)) {
        e.preventDefault();
        setShortcutsOpen(false);
        setProfileOpen(false);
        setAlertsOpen((prev) => !prev);
        return;
      }

      const calcBinding = getShortcutById("action.calculator");
      if (calcBinding && matchesShortcutCombo(e, calcBinding.combo, editable)) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(APP_SHORTCUT_CALCULATOR_EVENT, { cancelable: true }));
        return;
      }

      if (!editable && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "[") {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }

      const switchPersonBinding = getShortcutById("action.switch_person");
      if (switchPersonBinding && matchesShortcutCombo(e, switchPersonBinding.combo, editable)) {
        e.preventDefault();
        setShortcutsOpen(false);
        setProfileOpen(false);
        setAlertsOpen(false);
        setDrawerOpen(false);
        setMobileSearchOpen(false);
        if (switcherOpen) {
          closeSwitcher();
        } else {
          openSwitcher();
        }
        return;
      }

      const printBinding = getShortcutById("action.print");
      if (printBinding && matchesShortcutCombo(e, printBinding.combo, editable)) {
        e.preventDefault();
        const printRoot = document.querySelector(".print-modal-content") || document.querySelector(".glass-popup");
        if (printRoot) {
          const btns = Array.from(printRoot.querySelectorAll<HTMLButtonElement>("button"));
          const printBtn = btns.find((b) => /print/i.test(b.textContent || ""));
          if (printBtn) {
            printBtn.click();
            return;
          }
        }
        window.print();
        return;
      }

      const navMatch = shortcutBindings.find(
        (b) => b.route && matchesShortcutCombo(e, b.combo, editable)
      );
      if (navMatch && navMatch.route) {
        e.preventDefault();
        setShortcutsOpen(false);
        setProfileOpen(false);
        setAlertsOpen(false);
        setDrawerOpen(false);
        navigate(navMatch.route);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const digitRoute = DIGIT_NAV_ALIASES[e.code];
        if (digitRoute) {
          e.preventDefault();
          setShortcutsOpen(false);
          setProfileOpen(false);
          setAlertsOpen(false);
          setDrawerOpen(false);
          navigate(digitRoute);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    navigate,
    mobileSearchOpen,
    profileOpen,
    shortcutsOpen,
    alertsOpen,
    drawerOpen,
    switcherOpen,
    openSwitcher,
    closeSwitcher,
    setAlertsOpen,
    setProfileOpen,
    shortcutBindings,
    getShortcutById,
  ]);

  const filteredAlerts = systemAlerts.filter((a) => {
    if (alertFilter === "stock") return a.category === "cement" || a.category === "hcb" || a.category === "pumice";
    if (alertFilter === "credit") return a.category === "customer_credit" || a.category === "supplier_credit";
    return true;
  });

  const pendingOrdersCount = orders ? orders.filter((o) => o.status === "pending_quote").length : 0;
  const isRouteAllowed = canAccessRoute(location.pathname);

  const rawNavSections: NavSection[] = [
    {
      group: "Overview",
      items: [{ label: "Dashboard", to: "/dashboard", icon: Home, end: true }],
    },
    {
      group: "Operations & Materials",
      items: [
        {
          label: "Orders",
          to: "/orders",
          icon: Package,
          meta: pendingOrdersCount > 0 ? `${pendingOrdersCount}` : undefined,
        },
        { label: "Dispatches", to: "/dispatches", icon: Truck },
        { label: "Production", to: "/production", icon: Factory },
        { label: "Machines", to: "/machines", icon: Cog },
        { label: "HCB Stock", to: "/hcb-stock", icon: Boxes },
        { label: "Sales", to: "/sales", icon: Receipt },
        { label: "Proforma", to: "/proforma", icon: FileText },
        { label: "Official Letters", to: "/letters", icon: Mail },
        { label: "Customers", to: "/customers", icon: Users },
        { label: "Material Purchase", to: "/material-purchase", icon: ShoppingCart },
        { label: "Pumice Purchase", to: "/pumice-purchase", icon: Layers },
      ],
    },
    {
      group: "Finance & Insights",
      items: [
        { label: "Material Stock", to: "/material-stock", icon: Boxes, meta: `${cementStockBags}` },
        { label: "Rec & Pay", to: "/receipts-payments", icon: Wallet },
        { label: "Expenses", to: "/expenses", icon: CreditCard },
        { label: "Tax & VAT", to: "/tax-ledger", icon: FileSpreadsheet },
        { label: "Cement Other Use", to: "/cement-other-use", icon: Layers },
        { label: "Labour Payment", to: "/labour-payment", icon: HardHat },
        { label: "Price Calculator", to: "/price-calculator", icon: Calculator },
        { label: "Reports", to: "/reports", icon: BarChart3, end: true },
        { label: "Bank Statement", to: "/bank-statement", icon: Landmark },
      ],
    },
    {
      group: "System",
      items: [{ label: "Settings", to: "/settings", icon: Settings, versionText: APP_VERSION_LABEL }],
    },
  ];

  const showPreferencesLink = canAccessRoute("/settings");
  const visibleNavSections = rawNavSections
    .filter((section) => section.group !== "System")
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => canAccessRoute(item.to)),
    }))
    .filter((section) => section.items.length > 0);

  const renderNavContent = (onItemClick?: () => void, showIcons = true) => (
    <div className="flex flex-col h-full justify-between overflow-x-hidden">
      <nav aria-label="Primary navigation" className="flex-1 space-y-4 py-3 px-2.5 overflow-y-auto overflow-x-hidden">
        {visibleNavSections.map((section) => (
          <div key={section.group} className="space-y-1">
            <p className="fs-nav-group-label px-2.5 text-[10px] font-semibold tracking-wider uppercase">
              {section.group}
            </p>
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const hint = getHintForRoute(item.to);
                const isMaterialLow = item.to === "/material-stock" && cementStatus !== "normal";
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onItemClick}
                    title={hint ? `${item.label} (${hint})` : item.label}
                    className="fs-nav-item flex items-center gap-2.5 rounded-lg whitespace-nowrap px-2.5 text-[13px] min-w-0"
                  >
                    {showIcons && (
                      <Icon
                        className="w-4 h-4 shrink-0"
                        strokeWidth={1}
                        data-keep-icon="true"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{item.label}</span>
                    {item.meta !== undefined && (
                      <span
                        className={cn(
                          "ml-auto text-[11px] font-mono font-medium tabular-nums",
                          isMaterialLow ? "text-amber-600" : "opacity-65"
                        )}
                      >
                        {item.meta}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {showPreferencesLink && (
        <div className="fs-nav-footer p-2.5 shrink-0">
          <NavLink
            to="/settings"
            onClick={onItemClick}
            title="Preferences"
            className="fs-nav-item flex items-center gap-2.5 rounded-lg whitespace-nowrap px-2.5 text-[13px] min-w-0"
          >
            {showIcons && (
              <Settings
                className="w-4 h-4 shrink-0"
                strokeWidth={1}
                data-keep-icon="true"
                aria-hidden="true"
              />
            )}
            <span className="truncate">Preferences</span>
            <span className="ml-auto text-[10px] font-mono tabular-nums opacity-55">
              {APP_VERSION_LABEL}
            </span>
          </NavLink>
        </div>
      )}
    </div>
  );

  const handleMainTouchStart = (e: React.TouchEvent) => {
    if (typeof window !== "undefined" && window.innerWidth >= 640) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const targetEl = e.target instanceof HTMLElement ? e.target : null;
    const scroller = targetEl?.closest(".overflow-x-auto") as HTMLElement | null;
    const insideScroller = Boolean(scroller && scroller.scrollWidth > scroller.clientWidth + 4);
    mainSwipeStartRef.current = { x: touch.clientX, y: touch.clientY, insideScroller };
  };

  const handleMainTouchEnd = (e: React.TouchEvent) => {
    if (!mainSwipeStartRef.current) return;
    const start = mainSwipeStartRef.current;
    mainSwipeStartRef.current = null;
    if (e.changedTouches.length !== 1) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const fromEdge = start.x <= 40 && dx > 45 && Math.abs(dy) < 90;
    const generalSwipe = !start.insideScroller && dx > 95 && Math.abs(dx) > Math.abs(dy) * 1.8;
    if (fromEdge || generalSwipe) setDrawerOpen(true);
  };

  const handleDrawerTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    drawerSwipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleDrawerTouchEnd = (e: React.TouchEvent) => {
    if (!drawerSwipeStartRef.current) return;
    const start = drawerSwipeStartRef.current;
    drawerSwipeStartRef.current = null;
    if (e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (dx < -45 && Math.abs(dx) > Math.abs(dy) * 1.2) setDrawerOpen(false);
  };

  const renderAlertsBody = () => (
    <>
      <div className="p-3.5 border-b border-slate-900/8 flex items-center justify-between bg-white/45 shrink-0">
        <div>
          <h3 className="text-xs font-bold text-slate-900">Notifications</h3>
          <p className="text-[11px] text-slate-500">
            {systemAlerts.length} active stock &amp; credit alert{systemAlerts.length === 1 ? "" : "s"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAlertsOpen(false)}
          className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-white/70 cursor-pointer"
          aria-label="Close notifications"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-2 border-b border-slate-900/8 shrink-0">
        <div className="glass-segment grid grid-cols-3 gap-1">
          {[
            { id: "all", label: `All (${systemAlerts.length})` },
            {
              id: "stock",
              label: `Stock (${systemAlerts.filter((a) => a.category === "cement" || a.category === "hcb" || a.category === "pumice").length})`,
            },
            {
              id: "credit",
              label: `Credit (${systemAlerts.filter((a) => a.category === "customer_credit" || a.category === "supplier_credit").length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAlertFilter(tab.id as "all" | "stock" | "credit")}
              className={cn(
                "py-1.5 px-2 rounded-[0.45rem] text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-all",
                alertFilter === tab.id
                  ? "glass-segment-active"
                  : "text-slate-600 hover:text-slate-900"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-80 overflow-y-auto divide-y divide-slate-900/6">
        {filteredAlerts.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-xs font-bold text-slate-900">All Clear</p>
            <p className="text-[11px] text-slate-500">
              No low stock or unpaid credit alerts in this category.
            </p>
          </div>
        ) : (
          filteredAlerts.map((alert) => (
            <div
              key={alert.id}
              className="p-3.5 hover:bg-white/55 flex items-start justify-between gap-3 transition-colors"
            >
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 block mb-0.5">
                  {alert.category === "customer_credit" || alert.category === "supplier_credit"
                    ? "Credit"
                    : "Stock"}
                </span>
                <p className="text-xs font-semibold text-slate-900 leading-snug">
                  {alert.title}
                </p>
                <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
                  {alert.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAlertsOpen(false);
                  navigate(alert.route);
                }}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/75 hover:bg-white border border-slate-900/10 text-slate-900 text-[11px] font-semibold cursor-pointer whitespace-nowrap shadow-sm transition-colors"
              >
                {alert.actionLabel}
              </button>
            </div>
          ))
        )}
      </div>
    </>
  );

  const renderProfileBody = () => (
    <div className="divide-y divide-slate-900/8">
      {/* Account Summary */}
      <div className="p-3.5 flex items-center gap-3 bg-white/45">
        <RoleAvatar
          role={role}
          name={activeStaffName || companyDisplayName}
          className="w-11 h-11 border border-white/85 shadow-sm"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-slate-900 truncate">
            {activeStaffName || companyDisplayName || `${roleMeta.label} Profile`}
          </p>
          <p className="text-[11px] font-medium text-slate-600 truncate">
            {roleMeta.label}
            {activeStaffName && companyDisplayName ? ` · ${companyDisplayName}` : ""}
            {company?.email ? ` · ${company.email}` : company?.phone ? ` · ${company.phone}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setProfileOpen(false)}
          className="p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-white/70 cursor-pointer shrink-0"
          aria-label="Close profile menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Actions */}
      <div className="p-2 space-y-1">
        <button
          type="button"
          onClick={() => {
            setProfileOpen(false);
            openSwitcher();
          }}
          title={
            getHintForAction("action.switch_person")
              ? `Switch Person / Role (${getHintForAction("action.switch_person")})`
              : "Switch Person / Role"
          }
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-white/65 text-xs font-semibold text-slate-800 cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="truncate">Switch Role</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 shrink-0 max-w-[165px]">
            <RoleIcon role={role} className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{activeStaffName || roleMeta.label}</span>
            {getHintForAction("action.switch_person") && (
              <kbd className="px-1.5 py-0.5 rounded bg-white/75 border border-slate-900/10 font-mono text-[10px] text-slate-500 shrink-0">
                {getHintForAction("action.switch_person")}
              </kbd>
            )}
          </span>
        </button>

        {canAccessRoute("/settings") && (
          <button
            type="button"
            onClick={() => {
              setProfileOpen(false);
              navigate("/settings");
            }}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-white/65 text-xs font-semibold text-slate-800 cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              <Settings className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Company &amp; Security Settings</span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setProfileOpen(false);
            setShortcutsOpen(true);
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-white/65 text-xs font-semibold text-slate-800 cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            <Keyboard className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Keyboard Shortcuts</span>
          </span>
          <kbd className="px-1.5 py-0.5 rounded bg-white/75 border border-slate-900/10 font-mono text-[10px] text-slate-500">
            ?
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => {
            setProfileOpen(false);
            navigate("/settings");
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-white/65 text-xs font-semibold text-slate-800 cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2.5 min-w-0">
            <Settings className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
            <span className="truncate">Factory Settings</span>
          </span>
          <span className="text-[10px] font-semibold text-slate-500 shrink-0">
            {APP_VERSION_LABEL}
          </span>
        </button>

        {/* Sign Out paused while Firebase & login page are paused */}

        <div className="px-1 pt-0.5">
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );

  const shellStyle = {
    ["--sidebar-width" as string]: `${Math.round(sidebarWidth)}px`,
    ["--sidebar-side" as string]: sidebarSide,
  } as React.CSSProperties;

  return (
    <div
      style={shellStyle}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      data-sidebar-side={sidebarSide}
      data-resizing={isResizingSidebar ? "true" : "false"}
      className="floating-shell-canvas relative min-h-[100dvh] flex flex-col md:flex-row text-foreground overflow-x-clip w-full bg-transparent print:block print:min-h-0 print:h-auto print:overflow-visible print:bg-white print:p-0 print:gap-0"
    >
      {/* Static Ambient Mesh Backdrop (mobile only; desktop uses neutral detached shell canvas) */}
      <div className="glass-ambient-canvas md:hidden print:hidden" aria-hidden="true" />

      {/* Desktop Floating Detached Sidebar Sheet */}
      <aside
        aria-label="Sidebar navigation"
        aria-hidden={sidebarCollapsed}
        data-collapsed={sidebarCollapsed ? "true" : "false"}
        className="floating-shell-sidebar hidden md:flex flex-col print:hidden"
      >
        {/* Brand Header */}
        <div className="fs-nav-header h-14 flex items-center justify-between gap-2 px-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/kfb-logo-accent.png"
              alt={companyDisplayName || "KFB logo"}
              data-kfb-logo-target="desktop"
              draggable={false}
              className="h-7 w-7 shrink-0 bg-transparent object-contain"
            />
            {companyDisplayName && (
              <span className="text-[13px] font-semibold tracking-tight truncate">
                {companyDisplayName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarSide((prev) => (prev === "left" ? "right" : "left"))}
            title={sidebarSide === "left" ? "Dock sidebar to right" : "Dock sidebar to left"}
            aria-label={sidebarSide === "left" ? "Dock sidebar to right" : "Dock sidebar to left"}
            data-keep-icon="true"
            className="fs-toolbar-btn h-7 w-7 rounded-md flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" strokeWidth={1} aria-hidden="true" />
          </button>
        </div>

        {/* Grouped Navigation Links + Footer Preferences (text-only on desktop) */}
        <div className="flex-1 min-h-0 overflow-hidden">
          {renderNavContent(undefined, false)}
        </div>

        {/* Inner-edge pointer-capture drag resize handle (196px–300px) */}
        {!sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            aria-valuenow={Math.round(sidebarWidth)}
            data-side={sidebarSide}
            data-active={isResizingSidebar ? "true" : "false"}
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerEnd}
            onPointerCancel={handleResizePointerEnd}
            className="floating-shell-resize-handle"
          />
        )}
      </aside>

      {/* Mobile Slide-Over Overlay Drawer (< md) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden print:hidden"
          onTouchStart={handleDrawerTouchStart}
          onTouchEnd={handleDrawerTouchEnd}
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="floating-mobile-drawer fixed inset-y-0 left-0 w-72 max-w-[85vw] h-[100dvh] z-10 flex flex-col pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))]"
          >
            <div className="fs-nav-header h-14 flex items-center justify-between px-4 shrink-0">
              <Brand />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="fs-toolbar-btn p-2 rounded-lg cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                aria-label="Close menu"
                data-keep-icon="true"
              >
                <X className="w-4 h-4" strokeWidth={1} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              {renderNavContent(() => setDrawerOpen(false), true)}
            </div>
            <div className="px-3 pb-2 shrink-0 empty:hidden">
              <PWAInstallButton variant="drawer" />
            </div>
          </div>
        </div>
      )}

      {/* Main Content Pane Sheet (detached rounded sheet on desktop) */}
      <main
        ref={mainScrollRef}
        onScroll={(e) => {
          if (typeof window !== "undefined" && window.innerWidth >= 768) {
            setIsScrolled(e.currentTarget.scrollTop > 6);
          }
        }}
        onTouchStart={handleMainTouchStart}
        onTouchEnd={handleMainTouchEnd}
        className="floating-shell-main relative z-10 flex-1 flex flex-col min-w-0 w-full print:block print:flex-none print:overflow-visible print:border-0 print:rounded-none print:bg-white"
      >
        {/* Top Toolbar (sticky inside desktop main sheet, fixed on mobile) */}
        <header
          className={cn(
            "glass-header floating-shell-toolbar fixed top-0 left-0 right-0 md:sticky md:top-auto z-40 min-h-[calc(3.5rem+env(safe-area-inset-top))] md:min-h-[56px] pt-safe md:pt-0 px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2.5 sm:gap-4 print:hidden",
            isScrolled && "glass-header--scrolled"
          )}
        >
          {/* Left: Mobile Logo Drawer Trigger + Desktop Sidebar Toggle ([) */}
          <div className="flex items-center gap-2 min-w-0 md:shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="md:hidden w-10 h-10 bg-transparent border-0 shadow-none flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-transform"
              aria-label="Open menu"
            >
              <img
                src="/assets/kfb-logo-accent.png"
                alt="KFB logo"
                data-kfb-logo-target="mobile"
                draggable={false}
                className="w-8 h-8 bg-transparent object-contain"
              />
            </button>

            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              data-keep-icon="true"
              title={sidebarCollapsed ? "Show sidebar ([)" : "Hide sidebar ([)"}
              aria-label={sidebarCollapsed ? "Show sidebar" : "Hide sidebar"}
              aria-expanded={!sidebarCollapsed}
              className="hidden md:flex fs-toolbar-btn h-9 w-9 rounded-lg items-center justify-center cursor-pointer shrink-0"
            >
              {sidebarSide === "left" ? (
                <PanelLeft className="w-4 h-4" strokeWidth={1} aria-hidden="true" />
              ) : (
                <PanelRight className="w-4 h-4" strokeWidth={1} aria-hidden="true" />
              )}
            </button>

            {sidebarCollapsed && (
              <img
                src="/assets/kfb-logo-accent.png"
                alt="KFB logo"
                data-kfb-logo-target="desktop"
                draggable={false}
                className="hidden md:block h-7 w-7 shrink-0 bg-transparent object-contain"
              />
            )}

            <h1 className="md:hidden text-sm font-bold tracking-tight text-slate-900 truncate">
              {currentScreenTitle}
            </h1>
          </div>

          {/* Center: Wide Glass Search Capsule (Desktop) & Expandable Search Overlay (Mobile) */}
          <TopBarSearch
            inputRef={desktopSearchInputRef}
            mobileExpanded={mobileSearchOpen}
            onMobileExpandedChange={(expanded) => {
              setMobileSearchOpen(expanded);
              if (expanded) {
                setAlertsOpen(false);
                setProfileOpen(false);
              }
            }}
          />

          {/* Right: Hide Numbers Toggle + Mobile Search Trigger + Notification Glass Button + Profile Image & Dropdown */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Hide Numbers Privacy Toggle (Desktop & Mobile) */}
            <button
              type="button"
              onClick={toggleAmountsHidden}
              data-keep-icon="true"
              data-amounts-hidden={amountsHidden ? "true" : "false"}
              title={
                amountsHidden
                  ? "Show numbers (sales, revenue, expenses, purchases)"
                  : "Hide numbers (sales, revenue, expenses, purchases)"
              }
              aria-label={amountsHidden ? "Show financial numbers" : "Hide financial numbers"}
              aria-pressed={amountsHidden}
              className="glass-circle-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer shrink-0"
            >
              {amountsHidden ? (
                <EyeOff className="w-4 h-4" strokeWidth={1} aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" strokeWidth={1} aria-hidden="true" />
              )}
            </button>

            {/* Mobile Expandable Search Trigger */}
            <button
              type="button"
              onClick={() => {
                setAlertsOpen(false);
                setProfileOpen(false);
                setMobileSearchOpen(true);
              }}
              aria-label="Open search"
              className="md:hidden glass-circle-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
            </button>

            {/* Glass Notification Control */}
            <div ref={notificationsRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setMobileSearchOpen(false);
                  setAlertsOpen((v) => !v);
                }}
                title="Stock & Credit Notifications"
                aria-label="Notifications"
                aria-expanded={alertsOpen}
                className="glass-circle-btn relative w-10 h-10 rounded-full flex items-center justify-center cursor-pointer"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {systemAlerts.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center ring-2 ring-white/85 shadow-sm">
                    {systemAlerts.length > 99 ? "99+" : systemAlerts.length}
                  </span>
                )}
              </button>

              {/* Desktop Animated Floating Glass Notification Dropdown */}
              {alertsMenu.mounted && (
                <div
                  data-open={alertsMenu.visible ? "true" : "false"}
                  className="hidden md:block glass-dropdown-panel glass-popup absolute right-0 top-full mt-2.5 w-96 z-50 overflow-hidden shadow-2xl"
                >
                  {renderAlertsBody()}
                </div>
              )}
            </div>

            {/* Profile Image & Floating Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setAlertsOpen(false);
                  setMobileSearchOpen(false);
                  setProfileOpen((v) => !v);
                }}
                title={`${activeStaffName ? `${activeStaffName} (${roleMeta.label})` : companyDisplayName || roleMeta.label} · Account & Settings`}
                aria-label="Open profile menu"
                aria-expanded={profileOpen}
                className="glass-avatar-btn w-10 h-10 rounded-full flex items-center justify-center cursor-pointer overflow-hidden"
              >
                <RoleAvatar
                  role={role}
                  name={activeStaffName || companyDisplayName}
                  className="w-full h-full"
                />
              </button>

              {/* Desktop Animated Floating Glass Profile Dropdown */}
              {profileMenu.mounted && (
                <div
                  data-open={profileMenu.visible ? "true" : "false"}
                  className="hidden md:block glass-dropdown-panel glass-popup absolute right-0 top-full mt-2.5 w-80 z-50 overflow-hidden shadow-2xl"
                >
                  {renderProfileBody()}
                </div>
              )}
            </div>
          </div>
        </header>
        <div
          className="h-[calc(3.5rem+env(safe-area-inset-top))] md:hidden shrink-0 print:hidden"
          aria-hidden="true"
        />

        {/* Mobile Glass Bottom Sheet: Notifications */}
        {alertsMenu.mounted && (
          <div className="md:hidden fixed inset-0 z-50 print:hidden" data-mobile-alerts-sheet>
            <div
              data-open={alertsMenu.visible ? "true" : "false"}
              className="glass-sheet-backdrop fixed inset-0 bg-slate-950/40 backdrop-blur-sm"
              onClick={() => setAlertsOpen(false)}
            />
            <div
              data-open={alertsMenu.visible ? "true" : "false"}
              className="glass-bottom-sheet glass-popup fixed inset-x-0 bottom-0 z-10 max-h-[82dvh] flex flex-col pb-safe shadow-2xl overflow-hidden"
            >
              <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                <span className="w-10 h-1 rounded-full bg-slate-400/50" aria-hidden="true" />
              </div>
              {renderAlertsBody()}
            </div>
          </div>
        )}

        {/* Mobile Glass Bottom Sheet: Profile, Theme & Role Menu */}
        {profileMenu.mounted && (
          <div className="md:hidden fixed inset-0 z-50 print:hidden" data-mobile-profile-sheet>
            <div
              data-open={profileMenu.visible ? "true" : "false"}
              className="glass-sheet-backdrop fixed inset-0 bg-slate-950/40 backdrop-blur-sm"
              onClick={() => setProfileOpen(false)}
            />
            <div
              data-open={profileMenu.visible ? "true" : "false"}
              className="glass-bottom-sheet glass-popup fixed inset-x-0 bottom-0 z-10 max-h-[84dvh] overflow-y-auto pb-safe shadow-2xl"
            >
              <div className="flex justify-center pt-2.5 pb-1 shrink-0">
                <span className="w-10 h-1 rounded-full bg-slate-400/50" aria-hidden="true" />
              </div>
              {renderProfileBody()}
            </div>
          </div>
        )}

        {/* Page Body */}
        <div className="flex-1 p-3.5 pb-28 sm:p-5 sm:pb-28 md:p-6 md:pb-8 w-full print:block print:flex-none print:p-0">
          {/* Print-only Company Header for Printable Tables */}
          <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                {printCompanyName && (
                  <h2 className="text-lg font-extrabold uppercase tracking-tight text-slate-950">
                    {printCompanyName}
                  </h2>
                )}
                {(printCompanyPhone || printCompanyAddress) && (
                  <p className="text-xs font-medium text-slate-700 mt-0.5">
                    {[printCompanyPhone ? `Tel: ${printCompanyPhone}` : "", printCompanyAddress]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                {printCompanyTin && (
                  <p className="text-xs font-mono font-semibold text-slate-900 mt-0.5">
                    TIN: {printCompanyTin}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-sm font-bold uppercase text-slate-950">{currentScreenTitle}</p>
                <p className="text-xs text-slate-600 mt-0.5">Date: {formatDateWithDay(todayISO())}</p>
              </div>
            </div>
          </div>

          {offRouteDrafts.length > 0 && (
            <div className="mb-4 rounded-xl border border-amber-200/80 bg-amber-50/75 backdrop-blur-md shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-amber-950">Unsaved draft:</span>
                <span className="text-amber-900">
                  {offRouteDrafts
                    .map((d) => (d.summary ? `${d.label} (${d.summary})` : d.label))
                    .join(", ")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate(offRouteDrafts[0].route)}
                  className="glass-btn-primary text-xs py-1.5 px-3 cursor-pointer"
                >
                  Resume {offRouteDrafts[0].label}
                </button>
                <button
                  type="button"
                  onClick={() => clearDraft(offRouteDrafts[0].key)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300/80 bg-white/80 hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer transition-colors"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          {backupReminder.shouldRemind && can("backup_restore") && (
            <div className="mb-4 rounded-xl border border-sky-200/80 bg-sky-50/75 backdrop-blur-md shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sky-950">Backup Reminder:</span>
                <span className="text-sky-900">
                  {backupReminder.neverBackedUp
                    ? "No backup has been downloaded yet. Save a JSON copy to protect your local data."
                    : `No backup has been downloaded in the last ${backupReminder.daysSinceBackup} days.`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleQuickBackupDownload}
                  className="glass-btn-primary text-xs py-1.5 px-3 cursor-pointer"
                >
                  Download Backup
                </button>
                <button
                  type="button"
                  onClick={() => snoozeBackupReminder(24)}
                  className="px-3 py-1.5 rounded-lg border border-sky-200/80 bg-white/80 hover:bg-sky-100 text-sky-900 font-semibold cursor-pointer transition-colors"
                >
                  Remind Later
                </button>
              </div>
            </div>
          )}

          {isRouteAllowed ? (
            children
          ) : (
            <div className="max-w-lg mx-auto my-12 app-card p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
                <Lock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Your current role (<strong>{roleMeta.label}</strong>) does not have permission to open{" "}
                  <strong>{currentScreenTitle}</strong>. Switch to an authorized role to continue.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  className="app-btn app-btn-outline cursor-pointer min-h-[42px]"
                >
                  Back to Dashboard
                </button>
                <button
                  type="button"
                  onClick={openSwitcher}
                  className="px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer min-h-[42px] transition-colors"
                >
                  Switch Role
                </button>
              </div>
            </div>
          )}

          {/* Print-only Company Footer for Printable Tables */}
          <div className="hidden print:flex items-center justify-between border-t border-slate-300 pt-2.5 mt-6 text-[10px] text-slate-600">
            <span className="font-bold uppercase text-slate-900">{printCompanyName}</span>
            {(printCompanyPhone || printCompanyAddress) && (
              <span>
                {[printCompanyPhone ? `Tel: ${printCompanyPhone}` : "", printCompanyAddress]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </div>
        </div>
      </main>

      {/* Locked 2%-Frost Mobile Bottom Navigation Bar */}
      {(() => {
        const activeMobileTab = drawerOpen
          ? 4
          : location.pathname === "/" || location.pathname === "/dashboard"
            ? 0
            : location.pathname === "/sales"
              ? 1
              : location.pathname === "/production"
                ? 2
                : location.pathname === "/pumice-purchase"
                  ? 3
                  : 4;

        return (
          <div
            data-mobile-nav-dock
            className="md:hidden fixed bottom-2.5 inset-x-3 z-[10000] pb-safe pointer-events-auto print:hidden"
          >
            <nav aria-label="Mobile quick dock" className="w-full">
              <LiquidGlassTabBar
                variant="dock"
                pillOpacity={0.02}
                theme={mobileTheme === "obsidian" ? "dark" : "light"}
                labels={["Home", "Sales", "Production", "Pumice", "Menu"]}
                icons={[
                  <Home key="home" className="w-[18px] h-[18px]" aria-hidden="true" />,
                  <Receipt key="sales" className="w-[18px] h-[18px]" aria-hidden="true" />,
                  <Factory key="prod" className="w-[18px] h-[18px]" aria-hidden="true" />,
                  <Layers key="pumice" className="w-[18px] h-[18px]" aria-hidden="true" />,
                  <Menu key="menu" className="w-[18px] h-[18px]" aria-hidden="true" />,
                ]}
                activeIndex={activeMobileTab}
                onTabPress={(index) => {
                  if (index === 0) {
                    setDrawerOpen(false);
                    navigate("/dashboard");
                  } else if (index === 1) {
                    setDrawerOpen(false);
                    navigate("/sales");
                  } else if (index === 2) {
                    setDrawerOpen(false);
                    navigate("/production");
                  } else if (index === 3) {
                    setDrawerOpen(false);
                    navigate("/pumice-purchase");
                  } else {
                    setDrawerOpen(true);
                  }
                }}
              />
            </nav>
          </div>
        );
      })()}

      <RoleSwitcherModal
        open={switcherOpen}
        ownerPin={company.owner_security_pin}
        managerName={managerName}
        cashierName={cashierName}
        onClose={closeSwitcher}
      />
      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        onNavigate={(path) => navigate(path)}
      />
      <FloatingCalculator />
      <OfflineIndicator />
    </div>
  );
}
