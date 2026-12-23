import React, { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useData } from "../../context/DataContext";
import { useRole } from "../../context/RoleContext";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { OwnerPinDialog } from "../common/OwnerPinDialog";
import { RolesAccessCard } from "./RolesAccessCard";
import { notify } from "../../lib/notify";
import { desktopBridge } from "../../lib/desktopBridge";
import { normalizeLegacyHcbDescription, COMPANY_DEFAULTS } from "../../lib/constants";
import { KeyboardShortcutsModal } from "../common/KeyboardShortcutsModal";
import { useShortcutsConfig } from "../../lib/shortcuts";
import { APP_VERSION_LABEL } from "../../lib/version";
import { todayISO, formatDateWithDay, formatCurrency } from "../../lib/format";
import {
  formatBankAccountLabel,
  formatPrimaryCompanyBankString,
  getConfiguredBankAccounts,
  sanitizeBankAccounts,
} from "../../lib/bankAccounts";
import type { BankAccount } from "../../types";
import {
  APP_BACKUP_STATUS_CHANGED_EVENT,
  getBackupReminderStatus,
  recordBackupCompleted,
} from "../../lib/backupExtras";
import {
  deleteAutoSnapshot,
  APP_SNAPSHOTS_CHANGED_EVENT,
  getAutoSnapshotPayload,
  listAutoSnapshots,
  saveAutoSnapshot,
  type AutoSnapshotMeta,
} from "../../lib/autoSnapshots";
import { PWAInstallButton } from "../common/PWAInstallButton";
import { usePWAInstall, useOnlineStatus } from "../../hooks/usePWAInstall";
import { requestPWAUpdateCheck, APP_PWA_STATUS_EVENT, type PWAUpdateStatusDetail } from "../common/PWAUpdatePrompt";
import {
  APP_THEME_CHANGE_EVENT,
  DESKTOP_THEME_OPTIONS,
  getStoredDesktopTheme,
  saveDesktopTheme,
  type DesktopTheme,
} from "../../lib/theme";


export function SettingsView() {
  const {
    company,
    updateCompany,
    backupData,
    restoreData,
    resetDashboardNumbers,
    clearAllData,
    hcbTypes,
    addHcbType,
    updateHcbType,
    deleteHcbType,
    productions,
    sales,
    orders,
    materialPurchases,
    pumicePurchases,
  } = useData();

  const hasFactoryData =
    productions.length + sales.length + orders.length + materialPurchases.length + pumicePurchases.length > 0;
  const [backupStatus, setBackupStatus] = useState(() =>
    getBackupReminderStatus({ hasData: hasFactoryData })
  );

  useEffect(() => {
    const refresh = () => setBackupStatus(getBackupReminderStatus({ hasData: hasFactoryData }));
    refresh();
    window.addEventListener(APP_BACKUP_STATUS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(APP_BACKUP_STATUS_CHANGED_EVENT, refresh);
  }, [hasFactoryData]);

  const [desktopTheme, setDesktopTheme] = useState<DesktopTheme>(() => getStoredDesktopTheme());
  useEffect(() => {
    const syncDesktopTheme = () => setDesktopTheme(getStoredDesktopTheme());
    window.addEventListener(APP_THEME_CHANGE_EVENT, syncDesktopTheme);
    window.addEventListener("storage", syncDesktopTheme);
    return () => {
      window.removeEventListener(APP_THEME_CHANGE_EVENT, syncDesktopTheme);
      window.removeEventListener("storage", syncDesktopTheme);
    };
  }, []);

  const isDesktop = desktopBridge.isDesktop();
  const [desktopDbInfo, setDesktopDbInfo] = useState<{
    path?: string;
    sizeFormatted?: string;
    tableCount?: number;
    engine?: string;
  } | null>(null);
  const { role } = useRole();
  const isManager = role === "manager";
  const [shortcutsEditorOpen, setShortcutsEditorOpen] = useState<boolean>(false);
  const { hasCustomBindings, resetAllShortcuts } = useShortcutsConfig();
  const { isInstalled: isPwaInstalled } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [swReady, setSwReady] = useState<boolean>(false);
  const [updateChecking, setUpdateChecking] = useState<boolean>(false);
  const [updateAvailable, setUpdateAvailable] = useState<boolean>(false);

  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.storage?.persisted) {
      navigator.storage
        .persisted()
        .then((res) => setStoragePersisted(res))
        .catch(() => {});
    }
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          setSwReady(Boolean(reg));
          if (reg?.waiting) setUpdateAvailable(true);
        })
        .catch(() => {});
    }
    const handlePwaStatus = (e: Event) => {
      const detail = (e as CustomEvent<PWAUpdateStatusDetail>).detail;
      if (!detail) return;
      setSwReady(detail.hasRegistration);
      setUpdateAvailable(detail.needRefresh);
      setUpdateChecking(detail.checking);
    };
    window.addEventListener(APP_PWA_STATUS_EVENT, handlePwaStatus);
    return () => window.removeEventListener(APP_PWA_STATUS_EVENT, handlePwaStatus);
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    desktopBridge.getDbInfo().then((res) => {
      if (res.success && res.data) {
        setDesktopDbInfo(res.data);
      }
    });
  }, [isDesktop]);

  const [formData, setFormData] = useState({
    company_name: company.company_name,
    company_name_am: company.company_name_am ?? COMPANY_DEFAULTS.company_name_am ?? "",
    tin: company.tin || "",
    subtitle: company.subtitle,
    phone: company.phone,
    email: company.email,
    address: company.address,
    subcity: company.subcity ?? company.city ?? "",
    woreda: company.woreda ?? "",
    house_no: company.house_no ?? "",
    city: company.city,
    country: company.country || "Ethiopia",
    currency: company.currency,
    bank_account: company.bank_account || "",
    manager_name: company.manager_name || "",
    cashier_name: company.cashier_name || "",
  });

  const [thresholds, setThresholds] = useState({
    cement_low_threshold: company.cement_low_threshold,
    cement_critical_threshold: company.cement_critical_threshold,
    pumice_low_threshold: company.pumice_low_threshold ?? 0,
  });

  const [cashOpeningInput, setCashOpeningInput] = useState<string>(() =>
    String(company.cash_opening_balance ?? 0)
  );
  const [newOwnerPinInput, setNewOwnerPinInput] = useState("");
  const [confirmOwnerPinInput, setConfirmOwnerPinInput] = useState("");
  const [snapshots, setSnapshots] = useState<AutoSnapshotMeta[]>(() => listAutoSnapshots());

  useEffect(() => {
    const refreshSnaps = () => setSnapshots(listAutoSnapshots());
    refreshSnaps();
    window.addEventListener(APP_SNAPSHOTS_CHANGED_EVENT, refreshSnaps);
    return () => window.removeEventListener(APP_SNAPSHOTS_CHANGED_EVENT, refreshSnaps);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash.includes("manager-security-pin")) {
      const timer = setTimeout(() => {
        const el = document.getElementById("manager-security-pin");
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          const input = el.querySelector<HTMLInputElement>("input");
          if (input) input.focus();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, []);

  const [pinGuard, setPinGuard] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    confirmPhrase: string;
    requirePin?: boolean;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  const requestGuardedAction = (config: {
    title: string;
    description: string;
    confirmLabel: string;
    confirmPhrase: string;
    requirePin?: boolean;
    danger?: boolean;
    onConfirm: () => void;
  }) => {
    setPinGuard(config);
  };

  const scrollToManagerPin = () => {
    setTimeout(() => {
      const el = document.getElementById("manager-security-pin");
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const input = el.querySelector<HTMLInputElement>("input[type='password']");
        if (input) input.focus();
      }
    }, 80);
  };

  const [isEditingCompany, setIsEditingCompany] = useState(false);

  useEffect(() => {
    if (!isEditingCompany) {
      setFormData({
        company_name: company.company_name,
        company_name_am: company.company_name_am ?? COMPANY_DEFAULTS.company_name_am ?? "",
        tin: company.tin || "",
        subtitle: company.subtitle,
        phone: company.phone,
        email: company.email,
        address: company.address,
        subcity: company.subcity ?? company.city ?? "",
        woreda: company.woreda ?? "",
        house_no: company.house_no ?? "",
        city: company.city,
        country: company.country || "Ethiopia",
        currency: company.currency,
        bank_account: company.bank_account || "",
        manager_name: company.manager_name || "",
        cashier_name: company.cashier_name || "",
      });
    }
    setThresholds({
      cement_low_threshold: company.cement_low_threshold,
      cement_critical_threshold: company.cement_critical_threshold,
      pumice_low_threshold: company.pumice_low_threshold ?? 0,
    });
    setCashOpeningInput(String(company.cash_opening_balance ?? 0));
  }, [company, isEditingCompany]);


  // HCB Block Types Management State
  const [editingHcbType, setEditingHcbType] = useState<(typeof hcbTypes)[0] | null>(null);
  const [editHcbCode, setEditHcbCode] = useState("");
  const [editHcbName, setEditHcbName] = useState("");
  const [editHcbBlocksPerPanel, setEditHcbBlocksPerPanel] = useState("4");
  const [editHcbPanelsPerBag, setEditHcbPanelsPerBag] = useState("15");
  const [editHcbDefaultPrice, setEditHcbDefaultPrice] = useState("30");
  const [editHcbDesc, setEditHcbDesc] = useState("");
  const [isAddingHcbType, setIsAddingHcbType] = useState(false);
  const [newHcbCode, setNewHcbCode] = useState("");
  const [newHcbName, setNewHcbName] = useState("");
  const [newHcbBlocksPerPanel, setNewHcbBlocksPerPanel] = useState("4");
  const [newHcbPanelsPerBag, setNewHcbPanelsPerBag] = useState("15");
  const [newHcbDefaultPrice, setNewHcbDefaultPrice] = useState("30");
  const [newHcbDesc, setNewHcbDesc] = useState("");

  const openEditHcbType = (t: (typeof hcbTypes)[0]) => {
    setEditingHcbType(t);
    setEditHcbCode(t.code);
    setEditHcbName(t.name);
    setEditHcbBlocksPerPanel(String(t.blocks_per_panel || 4));
    setEditHcbPanelsPerBag(String(t.panels_per_cement_bag ?? 15));
    setEditHcbDefaultPrice(String(t.default_price || 30));
    setEditHcbDesc(normalizeLegacyHcbDescription(t.code, t.description));
  };

  const handleSaveEditHcbType = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHcbType || !editHcbCode.trim() || !editHcbName.trim()) return;
    updateHcbType(editingHcbType.id, {
      code: editHcbCode.trim().toUpperCase(),
      name: editHcbName.trim(),
      blocks_per_panel: Math.max(1, Number(editHcbBlocksPerPanel) || 1),
      panels_per_cement_bag: Math.max(1, Number(editHcbPanelsPerBag) || 1),
      default_price: Math.max(0, Number(editHcbDefaultPrice) || 0),
      description: editHcbDesc.trim() || undefined,
    });
    setEditingHcbType(null);
    notify.success(`Updated ${editHcbCode.trim().toUpperCase()} specifications`);
  };

  const handleCreateHcbType = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHcbCode.trim() || !newHcbName.trim()) return;
    addHcbType({
      code: newHcbCode.trim().toUpperCase(),
      name: newHcbName.trim(),
      blocks_per_panel: Math.max(1, Number(newHcbBlocksPerPanel) || 1),
      panels_per_cement_bag: Math.max(1, Number(newHcbPanelsPerBag) || 1),
      default_price: Math.max(0, Number(newHcbDefaultPrice) || 0),
      description: newHcbDesc.trim() || undefined,
    });
    setNewHcbCode("");
    setNewHcbName("");
    setNewHcbBlocksPerPanel("4");
    setNewHcbPanelsPerBag("15");
    setNewHcbDefaultPrice("30");
    setNewHcbDesc("");
    setIsAddingHcbType(false);
  };


  // Bank Accounts Management State
  const configuredBanks = useMemo(() => getConfiguredBankAccounts(company), [company]);
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBank, setEditingBank] = useState<BankAccount | null>(null);
  const [bankNameInput, setBankNameInput] = useState("");
  const [bankAccountNumberInput, setBankAccountNumberInput] = useState("");
  const [bankHolderInput, setBankHolderInput] = useState("");
  const [bankOpeningBalanceInput, setBankOpeningBalanceInput] = useState("0");
  const [bankNotesInput, setBankNotesInput] = useState("");

  const openAddBankModal = () => {
    setEditingBank(null);
    setBankNameInput("");
    setBankAccountNumberInput("");
    setBankHolderInput(company.company_name || "");
    setBankOpeningBalanceInput("0");
    setBankNotesInput("");
    setBankModalOpen(true);
  };

  const openEditBankModal = (bank: BankAccount) => {
    setEditingBank(bank);
    setBankNameInput(bank.bank_name);
    setBankAccountNumberInput(bank.account_number);
    setBankHolderInput(bank.account_holder || "");
    setBankOpeningBalanceInput(String(bank.opening_balance ?? 0));
    setBankNotesInput(bank.notes || "");
    setBankModalOpen(true);
  };

  const handleSaveBankAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = bankNameInput.trim();
    const cleanNum = bankAccountNumberInput.trim();
    if (!cleanName || !cleanNum) {
      notify.error("Bank name and account number are required.");
      return;
    }

    const baseList = sanitizeBankAccounts(configuredBanks);
    const nextItem: BankAccount = {
      id: editingBank?.id || `bank-${Date.now().toString(36)}`,
      bank_name: cleanName,
      account_number: cleanNum,
      account_holder: bankHolderInput.trim() || undefined,
      opening_balance: Number(bankOpeningBalanceInput) || 0,
      notes: bankNotesInput.trim() || undefined,
    };

    const nextAccounts = editingBank
      ? baseList.map((b) => (b.id === editingBank.id ? nextItem : b))
      : [...baseList, nextItem];

    const commitSave = () => {
      updateCompany({
        bank_accounts: nextAccounts,
        bank_account: formatPrimaryCompanyBankString(nextAccounts),
      });
      setBankModalOpen(false);
      setEditingBank(null);
      notify.success(
        editingBank
          ? `Updated bank account (${formatBankAccountLabel(nextItem)})`
          : `Added bank account (${formatBankAccountLabel(nextItem)})`
      );
    };

    const openingChanged =
      editingBank && Number(nextItem.opening_balance || 0) !== Number(editingBank.opening_balance || 0);
    if (openingChanged && company.owner_security_pin) {
      requestGuardedAction({
        title: "Verify Opening Balance Change",
        description: `Changing the opening balance of ${nextItem.bank_name} affects all running Bank Statement balances.`,
        confirmLabel: "Apply Opening Balance",
        confirmPhrase: "CONFIRM",
        onConfirm: commitSave,
      });
      return;
    }

    commitSave();
  };

  const handleDeleteBankAccount = (bank: BankAccount) => {
    const nextAccounts = configuredBanks.filter((b) => b.id !== bank.id);
    updateCompany({
      bank_accounts: nextAccounts,
      bank_account: formatPrimaryCompanyBankString(nextAccounts),
    });
    setBankModalOpen(false);
    setEditingBank(null);
    notify.success(`Removed bank account (${formatBankAccountLabel(bank)})`);
  };

  const handleSaveCompany = (e: React.FormEvent) => {
    e.preventDefault();
    updateCompany({
      ...formData,
      city: formData.subcity.trim() || formData.city,
    });
    setIsEditingCompany(false);
    notify.success("Company profile updated successfully");
  };

  const handleSaveThresholds = (e: React.FormEvent) => {
    e.preventDefault();
    updateCompany({
      cement_low_threshold: Number(thresholds.cement_low_threshold),
      cement_critical_threshold: Number(thresholds.cement_critical_threshold),
      pumice_low_threshold: Math.max(0, Number(thresholds.pumice_low_threshold) || 0),
    });
    notify.success("Stock thresholds updated successfully");
  };

  const handleSaveCashOpeningBalance = (e: React.FormEvent) => {
    e.preventDefault();
    const nextVal = Math.round((Number(cashOpeningInput) || 0) * 100) / 100;
    const applyChange = () => {
      updateCompany({ cash_opening_balance: nextVal });
      notify.success(`Cash opening balance set to ${formatCurrency(nextVal, company.currency)}.`);
    };
    if (nextVal !== Number(company.cash_opening_balance || 0) && company.owner_security_pin) {
      requestGuardedAction({
        title: "Verify Cash Opening Balance Edit",
        description: "Updating the Cash Drawer Opening Balance adjusts the running Cash Book ledger.",
        confirmLabel: "Save Cash Opening Balance",
        confirmPhrase: "CONFIRM",
        onConfirm: applyChange,
      });
      return;
    }
    applyChange();
  };

  const handleSetOwnerPin = (e: React.FormEvent) => {
    e.preventDefault();
    const p1 = newOwnerPinInput.trim();
    const p2 = confirmOwnerPinInput.trim();
    if (p1.length < 4) {
      notify.error("Owner Security PIN must be at least 4 characters.");
      return;
    }
    if (p1 !== p2) {
      notify.error("PIN and confirmation do not match.");
      return;
    }
    const applyPin = () => {
      updateCompany({ owner_security_pin: p1 });
      setNewOwnerPinInput("");
      setConfirmOwnerPinInput("");
      notify.success("Owner Security PIN saved. Sensitive restores and danger actions are now PIN-protected.");
    };
    if (company.owner_security_pin) {
      requestGuardedAction({
        title: "Verify Current Owner PIN",
        description: "Enter your existing Owner Security PIN to set a new PIN.",
        confirmLabel: "Update PIN",
        confirmPhrase: "CONFIRM",
        onConfirm: applyPin,
      });
      return;
    }
    applyPin();
  };

  const handleRemoveOwnerPin = () => {
    requestGuardedAction({
      title: "Remove Owner Security PIN",
      description: "Verify your current PIN to disable PIN protection on restores and resets.",
      confirmLabel: "Remove PIN",
      confirmPhrase: "REMOVE",
      danger: true,
      onConfirm: () => {
        updateCompany({ owner_security_pin: undefined });
        notify.success("Owner Security PIN removed.");
      },
    });
  };

  const handleExport = () => {
    const jsonStr = backupData();
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const filePrefix = (company.company_name || "Company").trim().replace(/[^a-zA-Z0-9_-]+/g, "_");
    a.download = `${filePrefix}_Backup_${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    recordBackupCompleted();
    notify.success("Complete database exported to JSON backup file");
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = ev.target?.result as string;
      if (!content) return;
      requestGuardedAction({
        title: "Restore JSON Backup File",
        description: `Restoring "${file.name}" will replace current factory data. An automatic recovery checkpoint will be saved before restoring.`,
        confirmLabel: "Restore Backup",
        confirmPhrase: "RESTORE",
        requirePin: true,
        danger: true,
        onConfirm: () => {
          const ok = restoreData(content);
          if (ok) {
            notify.success("Database restored successfully from backup file");
          } else {
            notify.error("Invalid backup file format");
          }
        },
      });
    };
    reader.readAsText(file);
  };

  const handleDesktopBackup = async () => {
    const saveChoice = await desktopBridge.selectBackupSavePath(
      `app_sqlite_backup_${todayISO()}.db`
    );
    if (!saveChoice.success || !saveChoice.path) {
      if (saveChoice.error && !saveChoice.error.toLowerCase().includes("cancelled")) {
        notify.error(saveChoice.error);
      }
      return;
    }
    const res = await desktopBridge.backupDatabase(saveChoice.path);
    if (res.success) {
      recordBackupCompleted();
      notify.success(`SQLite database backed up to ${res.path || saveChoice.path}`);
    } else {
      notify.error(res.error || "Failed to backup SQLite database");
    }
  };

  const handleDesktopRestore = async () => {
    const fileChoice = await desktopBridge.selectBackupFile();
    if (!fileChoice.success || !fileChoice.path) {
      if (fileChoice.error && !fileChoice.error.toLowerCase().includes("cancelled")) {
        notify.error(fileChoice.error);
      }
      return;
    }
    const chosenPath = fileChoice.path;
    requestGuardedAction({
      title: "Restore SQLite Database (.db)",
      description: `Replacing the active SQLite database with "${chosenPath}". Confirm to proceed.`,
      confirmLabel: "Restore SQLite DB",
      confirmPhrase: "RESTORE",
      requirePin: true,
      danger: true,
      onConfirm: async () => {
        const res = await desktopBridge.restoreDatabase(chosenPath);
        if (res.success) {
          notify.success("SQLite database restored cleanly. Reloading factory state...");
          setTimeout(() => window.location.reload(), 600);
        } else {
          notify.error(res.error || "Failed to restore SQLite database");
        }
      },
    });
  };

  const handleOpenDataFolder = async () => {
    const res = await desktopBridge.openDataFolder();
    if (!res.success && res.error) {
      notify.error(res.error);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Factory System Settings"
        subtitle={
          isManager
            ? "About company overview, cement threshold alerts, labour piece-rates, and database backup"
            : "Company overview and multi-phone cloud sync"
        }
        actions={
          <span
            title="Current application build version"
            className="text-[11px] font-mono font-semibold text-slate-500"
          >
            {APP_VERSION_LABEL}
          </span>
        }
      />

      {/* About Company Section (Replaces input fields with rich overview) */}
      <div className="app-card p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-lg bg-slate-900 text-white flex items-center justify-center font-black text-lg shrink-0">
              {company.company_name?.trim() ? company.company_name.trim().slice(0, 2).toUpperCase() : "—"}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-foreground tracking-tight">
                  {company.company_name?.trim() || (
                    <span className="text-slate-400 font-semibold italic">Company Name Not Set</span>
                  )}
                </h2>
                {company.company_name_am?.trim() && (
                  <span className="text-lg font-black text-slate-700 tracking-tight">
                    / {company.company_name_am}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                  Active Industrial Plant
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 font-medium">
                {company.subtitle || "Manufacturing Management System"} • Hollow Concrete Blocks (HCB)
              </p>
            </div>
          </div>

          {isManager && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFormData({
                  company_name: company.company_name,
                  company_name_am: company.company_name_am ?? COMPANY_DEFAULTS.company_name_am ?? "",
                  tin: company.tin || "",
                  subtitle: company.subtitle,
                  phone: company.phone,
                  email: company.email,
                  address: company.address,
                  subcity: company.subcity ?? company.city ?? "",
                  woreda: company.woreda ?? "",
                  house_no: company.house_no ?? "",
                  city: company.city,
                  country: company.country || "Ethiopia",
                  currency: company.currency,
                  bank_account: company.bank_account || "",
                  manager_name: company.manager_name || "",
                  cashier_name: company.cashier_name || "",
                });
                setIsEditingCompany(true);
              }}
              className="text-xs self-start sm:self-center"
            >
              Edit Details
            </Button>
          )}
        </div>

        {/* Commercial Specifications & Contact Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 space-y-1">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
              Official Contact
            </span>
            <p className="text-sm font-black font-mono text-foreground">{company.phone || "Not Set"}</p>
            <p className="text-[10px] text-muted-foreground">Plant &amp; Dispatch Desk</p>
          </div>

          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 space-y-1">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
              Company TIN
            </span>
            <p className="text-sm font-black font-mono text-foreground">{company.tin || "Not Set"}</p>
            <p className="text-[10px] text-muted-foreground">Tax Identification Number</p>
          </div>

          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 space-y-1">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
              Company Email
            </span>
            <p className="text-sm font-black text-foreground truncate" title={company.email}>{company.email || "Not Set"}</p>
            <p className="text-[10px] text-muted-foreground">Invoicing &amp; Administration</p>
          </div>

          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 space-y-1">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
              Operating Currency
            </span>
            <p className="text-sm font-black text-foreground">{company.currency || "ETB"} (Ethiopian Birr)</p>
            <p className="text-[10px] text-muted-foreground">Standard Factory Currency</p>
          </div>
        </div>

        {/* Facility Location & Machinery Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 text-xs space-y-1">
            <span className="font-bold text-foreground block">Company Address Details</span>
            <p className="text-muted-foreground">
              <span className="font-semibold text-foreground">Address:</span> {company.address || "Not Set"} ·{" "}
              <span className="font-semibold text-foreground">Subcity:</span> {company.subcity || company.city || "Not Set"}
            </p>
            <p className="text-muted-foreground">
              <span className="font-semibold text-foreground">Woreda:</span> {company.woreda || "Not Set"} ·{" "}
              <span className="font-semibold text-foreground">H.No:</span> {company.house_no || "Not Set"} ·{" "}
              <span className="font-medium text-foreground">{company.country || "Ethiopia"}</span>
            </p>
          </div>

          <div className="p-3.5 rounded border border-slate-300 bg-slate-50 text-xs space-y-1">
            <span className="font-bold text-foreground block">Manufacturing &amp; Banking</span>
            <p className="text-muted-foreground">(M1) &amp; (M2) • Standard HCB 10, 15, 20 &amp; 24</p>
            <p className="font-medium text-foreground">
              Banks Listed:{" "}
              <span className="font-mono font-bold">
                {configuredBanks.length > 0
                  ? `${configuredBanks.length} (${formatBankAccountLabel(configuredBanks[0])}${configuredBanks.length > 1 ? ` +${configuredBanks.length - 1} more` : ""})`
                  : company.bank_account || "Not Set"}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Company Bank Accounts (Manager only) */}
      {isManager && (
      <div className="app-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-300 pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">Company Bank Accounts</h3>
            <p className="text-xs text-muted-foreground">
              Banks listed here appear directly in payment method dropdowns across Sales, Orders, Expenses, Purchases &amp; Payroll and feed the Bank Statement report.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/reports?period=bank-statement"
              className="inline-flex items-center px-3 py-1.5 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              View Bank Statement
            </Link>
            <Button
              type="button"
              size="sm"
              onClick={openAddBankModal}
              className="text-xs font-bold cursor-pointer"
            >
              + Add Bank Account
            </Button>
          </div>
        </div>

        {configuredBanks.length === 0 ? (
          <div className="p-4 rounded border border-dashed border-slate-300 bg-slate-50 text-center space-y-2">
            <p className="text-xs font-semibold text-slate-700">
              No bank accounts added yet. Add your factory bank accounts (e.g. CBE, Awash, Abyssinia) to select them instead of generic Transfer.
            </p>
            <Button type="button" size="sm" onClick={openAddBankModal} className="text-xs font-bold cursor-pointer">
              Add First Bank Account
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {configuredBanks.map((bank, idx) => (
              <div key={bank.id} className="app-card p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-black text-foreground truncate">{bank.bank_name}</span>
                      {idx === 0 && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                          Primary
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono font-bold text-slate-700 mt-0.5">
                      {bank.account_number || "No Account #"}
                    </p>
                    {bank.account_holder && (
                      <p className="text-[11px] text-muted-foreground truncate">{bank.account_holder}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditBankModal(bank)}
                    className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 text-[10px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer shrink-0"
                  >
                    Edit
                  </button>
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground font-semibold">Opening Balance</span>
                  <span className="font-mono font-bold text-foreground tabular-nums">
                    {formatCurrency(bank.opening_balance || 0, company.currency)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {/* Cement, Pumice & Cash Opening Settings (Manager only) */}
      {isManager && (
      <div className="app-card p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-300 pb-3">
          <h3 className="text-base font-bold text-foreground">Inventory Thresholds &amp; Cash Opening Balance</h3>
          <span className="text-xs text-muted-foreground">Automated stock &amp; cash drawer triggers</span>
        </div>

        <form onSubmit={handleSaveThresholds} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3.5 rounded border border-amber-300 bg-amber-50">
              <label className="app-label text-amber-900 font-bold">
                Cement Low Warning (Bags)
              </label>
              <input
                type="number"
                min="1"
                value={thresholds.cement_low_threshold}
                onChange={(e) => setThresholds({ ...thresholds, cement_low_threshold: Number(e.target.value) })}
                className="app-input font-bold"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Triggers low-stock alert badge</p>
            </div>

            <div className="p-3.5 rounded border border-red-300 bg-red-50">
              <label className="app-label text-red-900 font-bold">
                Cement Critical Alert (Bags)
              </label>
              <input
                type="number"
                min="1"
                value={thresholds.cement_critical_threshold}
                onChange={(e) => setThresholds({ ...thresholds, cement_critical_threshold: Number(e.target.value) })}
                className="app-input font-bold"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Triggers emergency procurement alerts</p>
            </div>

            <div className="p-3.5 rounded border border-slate-300 bg-slate-50">
              <label className="app-label text-slate-900 font-bold">
                Pumice Low Alert (Trucks)
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={thresholds.pumice_low_threshold}
                onChange={(e) => setThresholds({ ...thresholds, pumice_low_threshold: Number(e.target.value) })}
                className="app-input font-bold"
              />
              <p className="text-[11px] text-muted-foreground mt-1">Set above 0 to alert when yard pumice runs low</p>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button type="submit">
              Save Thresholds
            </Button>
          </div>
        </form>

        <form onSubmit={handleSaveCashOpeningBalance} className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex-1 max-w-sm">
            <label className="app-label font-bold text-foreground">
              Cash on Hand Opening Balance ({company.currency || "ETB"})
            </label>
            <input
              type="number"
              step="0.01"
              value={cashOpeningInput}
              onChange={(e) => setCashOpeningInput(e.target.value)}
              className="app-input font-mono font-bold"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Starting physical cash before recorded receipts/expenses on the Cash Book ledger.
            </p>
          </div>
          <Button type="submit" variant="outline" className="text-xs font-bold shrink-0">
            Save Cash Opening Balance
          </Button>
        </form>
      </div>
      )}

      {/* Edit Company Profile Modal (Manager only) */}
      {isManager && isEditingCompany && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div
            className="glass-popup w-full max-w-2xl my-auto rounded p-4 sm:p-5 space-y-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-300">
              <h3 className="text-sm font-black uppercase text-foreground">Edit Company Details</h3>
              <button
                type="button"
                onClick={() => setIsEditingCompany(false)}
                className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveCompany} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="app-label">Factory / Company Name</label>
                  <input
                    type="text"
                    placeholder="Enter company name..."
                    value={formData.company_name}
                    onChange={(e) => setFormData({ ...formData, company_name: e.target.value })}
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Company Name (Amharic / አማርኛ)</label>
                  <input
                    type="text"
                    placeholder="Enter Amharic name..."
                    value={formData.company_name_am}
                    onChange={(e) => setFormData({ ...formData, company_name_am: e.target.value })}
                    className="app-input font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Subtitle / Slogan</label>
                <input
                  type="text"
                  value={formData.subtitle}
                  onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
                  className="app-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="app-label">Official Phone</label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
                <div>
                  <label className="app-label">Company TIN</label>
                  <input
                    type="text"
                    placeholder="e.g. 0012345678"
                    value={formData.tin}
                    onChange={(e) => setFormData({ ...formData, tin: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
                <div>
                  <label className="app-label">Company Email</label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="app-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                <div className="sm:col-span-2">
                  <label className="app-label">Address (አድራሻ)</label>
                  <input
                    type="text"
                    placeholder="e.g. Addis Ababa / Bole"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Subcity (ክ/ከተማ)</label>
                  <input
                    type="text"
                    placeholder="e.g. Lemi Kura"
                    value={formData.subcity}
                    onChange={(e) => setFormData({ ...formData, subcity: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Woreda (ወረዳ)</label>
                  <input
                    type="text"
                    placeholder="e.g. 08"
                    value={formData.woreda}
                    onChange={(e) => setFormData({ ...formData, woreda: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">H.No (የቤ.ቁ)</label>
                  <input
                    type="text"
                    placeholder="e.g. 123"
                    value={formData.house_no}
                    onChange={(e) => setFormData({ ...formData, house_no: e.target.value })}
                    className="app-input"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Country</label>
                <input
                  type="text"
                  value={formData.country}
                  onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                  className="app-input w-full sm:w-48"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="app-label">Currency Unit</label>
                  <input
                    type="text"
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                    className="app-input w-full sm:w-36"
                  />
                </div>
                <div>
                  <label className="app-label">Default Bank / Account Number</label>
                  <input
                    type="text"
                    placeholder="e.g. CBE 1000123456789"
                    value={formData.bank_account}
                    onChange={(e) => setFormData({ ...formData, bank_account: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="app-label">Manager Name (Male Profile)</label>
                  <input
                    type="text"
                    placeholder="Enter manager name..."
                    value={formData.manager_name}
                    onChange={(e) => setFormData({ ...formData, manager_name: e.target.value })}
                    className="app-input font-semibold"
                  />
                </div>
                <div>
                  <label className="app-label">Cashier Name (Female Profile)</label>
                  <input
                    type="text"
                    placeholder="Enter cashier name..."
                    value={formData.cashier_name}
                    onChange={(e) => setFormData({ ...formData, cashier_name: e.target.value })}
                    className="app-input font-semibold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsEditingCompany(false)}
                  className="px-4 py-1.5 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <Button type="submit">
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}


      {/* Standard HCB Block Types (Manager only) */}
      {isManager && (
      <div className="app-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-300 pb-3">
          <h3 className="text-base font-bold text-foreground">Standard HCB Block Types</h3>
          <Button
            type="button"
            size="sm"
            onClick={() => setIsAddingHcbType(true)}
            className="text-xs font-bold cursor-pointer"
          >
            + Add Block Type
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {hcbTypes.map((t) => (
            <div key={t.id} className="app-card p-3.5 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-black text-foreground">{t.code}</span>
                  <button
                    type="button"
                    onClick={() => openEditHcbType(t)}
                    title={`Edit ${t.code}`}
                    className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-50 text-[10px] font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    Edit
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t.name}
                  {normalizeLegacyHcbDescription(t.code, t.description) ? ` · ${normalizeLegacyHcbDescription(t.code, t.description)}` : ""}
                </p>
                <p className="text-[10px] font-bold text-emerald-700 mt-0.5">
                  Default: {t.default_price || 30} Br
                </p>
              </div>
              <div className="text-right flex flex-col items-end gap-1">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-slate-300 bg-slate-100 text-slate-800 whitespace-nowrap">
                  {t.blocks_per_panel} blk / pnl
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded border border-slate-300 bg-slate-50 text-slate-700 whitespace-nowrap">
                  {t.panels_per_cement_bag ?? 15} pnl / bag
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
      )}



      {/* Android App & Offline PWA Status (Manager only) */}
      {isManager && !isDesktop && (
        <div className="app-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
            <div>
              <h3 className="text-base font-bold text-foreground">Android App &amp; Offline Mode</h3>
              <p className="text-xs text-muted-foreground">
                Install the app on Android for standalone full-screen startup and 100% offline factory operation.
              </p>
            </div>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded text-[11px] font-bold border ${
                isPwaInstalled
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                  : "bg-sky-50 border-sky-300 text-sky-800"
              }`}
            >
              {isPwaInstalled ? "Installed Standalone App" : "Browser Mode"}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <p className="text-[11px] text-muted-foreground font-semibold">App Identity &amp; Version</p>
              <p className="font-bold text-foreground mt-0.5">App ({APP_VERSION_LABEL})</p>
              <p className="text-[10px] font-mono text-muted-foreground mt-0.5">com.blockmanufacturing.app</p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <p className="text-[11px] text-muted-foreground font-semibold">Offline App Cache</p>
              <p className="font-bold text-foreground mt-0.5">
                {swReady ? "Active & Offline Ready" : import.meta.env.DEV ? "Active after production build" : "Initializing cache..."}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Connection: {isOnline ? "Online" : "Offline (Local Data Active)"}
              </p>
            </div>
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
              <p className="text-[11px] text-muted-foreground font-semibold">Local Record Storage</p>
              <p className="font-bold text-foreground mt-0.5">
                {storagePersisted === true ? "Protected Persistent Storage" : "Local Device Storage"}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Updates never erase saved records
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <PWAInstallButton variant="settings" />
            <Button
              type="button"
              variant="outline"
              onClick={() => requestPWAUpdateCheck()}
              disabled={updateChecking}
              className="cursor-pointer text-xs font-bold"
            >
              {updateChecking
                ? "Checking Updates..."
                : updateAvailable
                ? "Update Ready — Review Banner"
                : "Check for App Updates"}
            </Button>
          </div>
        </div>
      )}

      {/* Backup & Restore (Manager only) */}
      {isManager && (
      <div className="app-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
          <h3 className="text-base font-bold text-foreground">Data Protection &amp; Database Backup</h3>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded text-[11px] font-bold border ${
              backupStatus.neverBackedUp || (backupStatus.daysSinceBackup !== null && backupStatus.daysSinceBackup >= 7)
                ? "bg-amber-50 border-amber-300 text-amber-800"
                : "bg-emerald-50 border-emerald-300 text-emerald-800"
            }`}
          >
            {backupStatus.neverBackedUp
              ? "No backup recorded yet"
              : backupStatus.daysSinceBackup === 0
              ? `Last backup: Today (${formatDateWithDay(todayISO())})`
              : `Last backup: ${backupStatus.daysSinceBackup} ${backupStatus.daysSinceBackup === 1 ? "day" : "days"} ago`}
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          All manufacturing records, sales ledgers, customer balances, Proforma Invoices, Official Letters, Saved Pumice Vendors, Price Calculator quotes, and stock states are stored locally offline. Download regular snapshot archives to safeguard operations.
        </p>

        {isDesktop && desktopDbInfo && (
          <div className="p-3 rounded border border-slate-300 bg-slate-50 text-xs space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-foreground">Local SQLite Engine:</span>
              <span className="font-mono text-slate-700">{desktopDbInfo.engine || "SQLite 3"} ({desktopDbInfo.tableCount || 21} tables)</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-foreground">Database File:</span>
              <span className="font-mono text-slate-700 break-all">{desktopDbInfo.path}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-foreground">Database Size:</span>
              <span className="font-mono text-slate-700">{desktopDbInfo.sizeFormatted || "0 KB"}</span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          {isDesktop && (
            <>
              <Button onClick={handleDesktopBackup} variant="default" className="cursor-pointer text-xs font-bold">
                Backup SQLite Database (.db)
              </Button>
              <Button onClick={handleDesktopRestore} variant="outline" className="cursor-pointer text-xs font-bold">
                Restore SQLite Database (.db)
              </Button>
              <Button onClick={handleOpenDataFolder} variant="outline" className="cursor-pointer text-xs">
                Open Database Folder
              </Button>
            </>
          )}

          <Button onClick={handleExport} variant="outline" className="cursor-pointer text-xs">
            Export Complete Backup (JSON)
          </Button>

          <label className="app-btn app-btn-outline cursor-pointer inline-flex items-center text-xs">
            Restore JSON Backup File
            <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
          </label>
        </div>

        {/* Automatic Recovery Snapshots */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-black uppercase tracking-wider text-foreground">
                Automatic Local Recovery Snapshots ({snapshots.length}/5)
              </h4>
              <p className="text-[11px] text-muted-foreground">
                Rolling checkpoints auto-saved every 10 minutes and before restores/resets.
                {isDesktop ? " Desktop app also keeps the last 10 .db backups in AppData\\Local\\Workspace\\backups on close." : ""}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                try {
                  const bundle = JSON.parse(backupData()) as Record<string, unknown>;
                  const saved = saveAutoSnapshot("Manual Checkpoint", bundle);
                  if (saved) {
                    notify.success("Local recovery snapshot saved.");
                  } else {
                    notify.info("Add factory records before saving a recovery checkpoint.");
                  }
                } catch {
                  notify.error("Failed to create recovery snapshot.");
                }
              }}
              className="text-xs font-bold"
            >
              + Save Checkpoint Now
            </Button>
          </div>

          {snapshots.length === 0 ? (
            <p className="text-[11px] text-muted-foreground italic">
              No automatic recovery checkpoints saved yet. Click "Save Checkpoint Now" or wait for the first automatic checkpoint.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 rounded border border-slate-300 bg-slate-50">
              {snapshots.map((snap) => (
                <div key={snap.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-foreground">{snap.reason}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {new Date(snap.createdAt).toLocaleString()}
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="font-mono text-[11px] text-slate-600">
                      {Math.max(1, Math.round((snap.sizeBytes || 0) / 1024))} KB
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const payload = getAutoSnapshotPayload(snap.id);
                        if (!payload) {
                          notify.error("Snapshot payload is missing.");
                          return;
                        }
                        requestGuardedAction({
                          title: "Restore Recovery Snapshot",
                          description: `Restore checkpoint "${snap.reason}" from ${new Date(snap.createdAt).toLocaleString()}?`,
                          confirmLabel: "Restore Snapshot",
                          confirmPhrase: "RESTORE",
                          requirePin: true,
                          danger: true,
                          onConfirm: () => {
                            const ok = restoreData(payload);
                            if (ok) notify.success("Factory state restored from local snapshot.");
                          },
                        });
                      }}
                      className="px-2 py-0.5 rounded bg-slate-900 text-white text-[11px] font-bold hover:bg-black cursor-pointer"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        requestGuardedAction({
                          title: "Delete Recovery Snapshot",
                          description: `Permanently delete snapshot "${snap.reason}"?`,
                          confirmLabel: "Delete Snapshot",
                          confirmPhrase: "DELETE",
                          requirePin: true,
                          danger: true,
                          onConfirm: () => {
                            deleteAutoSnapshot(snap.id);
                            notify.success("Snapshot removed.");
                          },
                        });
                      }}
                      className="px-2 py-0.5 rounded border border-slate-300 bg-white text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Desktop Appearance — Pure Black (#000000) Default Theme */}
      <div className="hidden md:block app-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">Desktop Appearance</h3>
            <p className="text-xs text-muted-foreground">
              Pure Black (#000000) with white text is the default desktop theme. You can switch to Slate Daylight anytime.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 max-w-xl">
          {DESKTOP_THEME_OPTIONS.map((opt) => {
            const active = desktopTheme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setDesktopTheme(opt.id);
                  saveDesktopTheme(opt.id);
                  notify.success(`Desktop theme set to ${opt.label}`);
                }}
                className={`flex items-center gap-3 p-3 rounded border text-left cursor-pointer transition-colors ${
                  active
                    ? "border-white bg-white/10"
                    : "border-slate-500/50 hover:border-white/70"
                }`}
              >
                <span
                  className="w-8 h-8 rounded shrink-0 border border-white/30"
                  style={{ background: opt.swatch }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <span>{opt.label}</span>
                    {active && <span className="text-[10px] font-mono opacity-80">(Active)</span>}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{opt.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Security, Roles & Owner PIN Protection (Manager only) */}
      {isManager && (
      <>
      <RolesAccessCard
        ownerPin={company.owner_security_pin}
        managerName={company.manager_name || ""}
        cashierName={company.cashier_name || ""}
        onSaveStaffNames={({ manager_name, cashier_name }) =>
          updateCompany({ manager_name, cashier_name })
        }
      />

      <div id="manager-security-pin" className="app-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">Manager Security PIN &amp; Safeguards</h3>
            <p className="text-xs text-muted-foreground">
              Protects backup restores, opening-balance edits, and destructive reset/clear actions.
            </p>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
              company.owner_security_pin
                ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                : "bg-slate-100 border-slate-300 text-slate-700"
            }`}
          >
            {company.owner_security_pin ? "PIN Protection Active" : "PIN Not Set (Phrase Confirmation)"}
          </span>
        </div>

        <form onSubmit={handleSetOwnerPin} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="app-label">
              {company.owner_security_pin ? "New Manager PIN (min 4 chars)" : "Set Manager Security PIN"}
            </label>
            <input
              type="password"
              value={newOwnerPinInput}
              onChange={(e) => setNewOwnerPinInput(e.target.value)}
              placeholder="Enter 4+ digit PIN"
              className="app-input font-mono"
            />
          </div>
          <div>
            <label className="app-label">Confirm PIN</label>
            <input
              type="password"
              value={confirmOwnerPinInput}
              onChange={(e) => setConfirmOwnerPinInput(e.target.value)}
              placeholder="Re-enter PIN"
              className="app-input font-mono"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button type="submit" className="text-xs font-bold">
              {company.owner_security_pin ? "Change PIN" : "Enable PIN"}
            </Button>
            {company.owner_security_pin && (
              <Button
                type="button"
                variant="outline"
                onClick={handleRemoveOwnerPin}
                className="text-xs font-bold text-rose-700 border-rose-300 hover:bg-rose-50"
              >
                Remove PIN
              </Button>
            )}
          </div>
        </form>
      </div>

      {/* Keyboard Shortcuts Customization */}
      <div className="app-card p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-foreground">
              Keyboard Shortcuts
            </h3>
            <p className="text-xs text-muted-foreground">
              Customize action and screen key bindings to your preferred shortcuts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasCustomBindings && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  resetAllShortcuts();
                  notify.success("All keyboard shortcuts restored to defaults.");
                }}
                className="text-xs font-bold cursor-pointer"
              >
                Reset All Defaults
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => setShortcutsEditorOpen(true)}
              className="text-xs font-bold cursor-pointer"
            >
              Edit Keyboard Shortcuts
            </Button>
          </div>
        </div>
      </div>

      {/* Danger Zone: Protected Reset & Wipe */}
      <div className="app-card p-5 border border-rose-300 bg-rose-50/50 space-y-3">
        <div className="border-b border-rose-200 pb-2.5">
          <h3 className="text-base font-black text-rose-800">Danger Zone — Reset &amp; Wipe Controls</h3>
          <p className="text-xs text-rose-900">
            Protected actions. An automatic recovery checkpoint is saved before any reset runs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              requestGuardedAction({
                title: "Reset Operational Transactions",
                description:
                  "Clears operational records (sales, orders, productions, expenses, payroll, stock movements, and tax entries) while keeping Company Profile, Bank Accounts, HCB Types, and Customer Profiles.",
                confirmLabel: "Reset Dashboard Data",
                confirmPhrase: "RESET",
                requirePin: true,
                danger: true,
                onConfirm: () => resetDashboardNumbers(),
              })
            }
            className="text-xs font-bold border-rose-400 text-rose-800 bg-white hover:bg-rose-100"
          >
            Reset Dashboard Numbers
          </Button>

          <Button
            type="button"
            variant="destructive"
            onClick={() =>
              requestGuardedAction({
                title: "Clear All Data & Site Storage",
                description:
                  "Permanently wipes all app data, company profile, localStorage, sessionStorage, cookies, IndexedDB databases, cached files, and service workers, then reloads the app completely empty.",
                confirmLabel: "Wipe Everything",
                confirmPhrase: "CLEAR",
                requirePin: true,
                danger: true,
                onConfirm: () => clearAllData(),
              })
            }
            className="text-xs font-bold"
          >
            Clear All Data
          </Button>
        </div>
      </div>

      <OwnerPinDialog
        open={Boolean(pinGuard)}
        title={pinGuard?.title || ""}
        description={pinGuard?.description || ""}
        confirmLabel={pinGuard?.confirmLabel || "Confirm"}
        confirmPhrase={pinGuard?.confirmPhrase || "CONFIRM"}
        ownerPin={company.owner_security_pin}
        requirePin={Boolean(pinGuard?.requirePin)}
        danger={Boolean(pinGuard?.danger)}
        onSetupPin={scrollToManagerPin}
        onConfirm={() => {
          const fn = pinGuard?.onConfirm;
          setPinGuard(null);
          fn?.();
        }}
        onCancel={() => setPinGuard(null)}
      />

      <KeyboardShortcutsModal
        open={shortcutsEditorOpen}
        onClose={() => setShortcutsEditorOpen(false)}
      />
      </>
      )}

      <div className="flex items-center justify-end pt-1">
        <span className="text-[11px] font-mono text-slate-500">
          Application Version {APP_VERSION_LABEL}
        </span>
      </div>


      {/* Edit HCB Block Type Modal (Manager only) */}
      {isManager && editingHcbType && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-300 pb-2.5">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">
                  Edit Block Type: {editingHcbType.code}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Update block dimensions, name, machine panel yield, and standard unit selling price
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingHcbType(null)}
                className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveEditHcbType} className="space-y-4 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Block Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={editHcbCode}
                    onChange={(e) => setEditHcbCode(e.target.value)}
                    className="app-input h-9 text-xs font-bold uppercase"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Display Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={editHcbName}
                    onChange={(e) => setEditHcbName(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Blocks Per Panel (Yield) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={editHcbBlocksPerPanel}
                    onChange={(e) => setEditHcbBlocksPerPanel(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Panels Per Bag (Cement) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    value={editHcbPanelsPerBag}
                    onChange={(e) => setEditHcbPanelsPerBag(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Default Price (Br / pc) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={editHcbDefaultPrice}
                    onChange={(e) => setEditHcbDefaultPrice(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Description / Specifications
                </label>
                <input
                  type="text"
                  value={editHcbDesc}
                  onChange={(e) => setEditHcbDesc(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-300">
                <button
                  type="button"
                  onClick={() => {
                    const target = editingHcbType;
                    setEditingHcbType(null);
                    requestGuardedAction({
                      title: `Delete HCB Type ${target.code}?`,
                      description: `Remove block type "${target.code}" from active configuration?`,
                      confirmLabel: "Delete Type",
                      confirmPhrase: "DELETE",
                      requirePin: true,
                      danger: true,
                      onConfirm: () => {
                        deleteHcbType(target.id);
                      },
                    });
                  }}
                  className="text-xs font-bold text-red-700 hover:bg-red-50 px-3 py-1.5 rounded border border-red-300 cursor-pointer"
                >
                  Delete Type
                </button>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingHcbType(null)}
                    className="cursor-pointer text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="cursor-pointer text-xs font-bold"
                  >
                    Save Changes
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add HCB Block Type Modal (Manager only) */}
      {isManager && isAddingHcbType && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-300 pb-2.5">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">Add New Block Type</h3>
                <p className="text-xs text-muted-foreground">
                  Add a new block product specification to your factory catalog
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddingHcbType(false)}
                className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreateHcbType} className="space-y-4 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Block Code <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. HCB 20, Hourdis 15"
                    value={newHcbCode}
                    onChange={(e) => setNewHcbCode(e.target.value)}
                    className="app-input h-9 text-xs font-bold uppercase"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Display Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 20cm Hollow Block"
                    value={newHcbName}
                    onChange={(e) => setNewHcbName(e.target.value)}
                    className="app-input h-9 text-xs"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Blocks Per Panel (Yield) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 4"
                    value={newHcbBlocksPerPanel}
                    onChange={(e) => setNewHcbBlocksPerPanel(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Panels Per Bag (Cement) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    placeholder="e.g. 15"
                    value={newHcbPanelsPerBag}
                    onChange={(e) => setNewHcbPanelsPerBag(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Default Price (Br / pc) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    placeholder="e.g. 34"
                    value={newHcbDefaultPrice}
                    onChange={(e) => setNewHcbDefaultPrice(e.target.value)}
                    className="app-input h-9 text-xs font-bold"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Description / Specifications
                </label>
                <input
                  type="text"
                  placeholder="e.g. High strength vibration-compacted"
                  value={newHcbDesc}
                  onChange={(e) => setNewHcbDesc(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-300">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsAddingHcbType(false)}
                  className="cursor-pointer text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="cursor-pointer text-xs font-bold"
                >
                  Save Block Type
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Bank Account Modal (Manager only) */}
      {isManager && bankModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 flex items-center justify-center p-4">
          <div className="glass-popup max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-300 pb-2.5">
              <div>
                <h3 className="text-sm font-black uppercase text-foreground">
                  {editingBank ? "Edit Bank Account" : "Add Bank Account"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  This account will appear in Payment Method lists and the Bank Statement report
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBankModalOpen(false);
                  setEditingBank(null);
                }}
                className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveBankAccount} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Bank Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. CBE, Awash Bank, Bank of Abyssinia, Dashen"
                  value={bankNameInput}
                  onChange={(e) => setBankNameInput(e.target.value)}
                  className="app-input h-9 text-xs font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Account Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 1000123456789"
                  value={bankAccountNumberInput}
                  onChange={(e) => setBankAccountNumberInput(e.target.value)}
                  className="app-input h-9 text-xs font-mono font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Account Holder
                  </label>
                  <input
                    type="text"
                    placeholder="Account holder name..."
                    value={bankHolderInput}
                    onChange={(e) => setBankHolderInput(e.target.value)}
                    className="app-input h-9 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-foreground mb-1">
                    Opening Balance (Br)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={bankOpeningBalanceInput}
                    onChange={(e) => setBankOpeningBalanceInput(e.target.value)}
                    className="app-input h-9 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Main operating account"
                  value={bankNotesInput}
                  onChange={(e) => setBankNotesInput(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-300">
                {editingBank ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteBankAccount(editingBank)}
                    className="text-xs font-bold text-red-700 hover:bg-red-50 px-3 py-1.5 rounded border border-red-300 cursor-pointer"
                  >
                    Delete Bank
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setBankModalOpen(false);
                      setEditingBank(null);
                    }}
                    className="cursor-pointer text-xs"
                  >
                    Cancel
                  </Button>
                  <Button type="submit" className="cursor-pointer text-xs font-bold">
                    {editingBank ? "Save Bank Account" : "Add Bank Account"}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
