import React, { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import type { PumicePurchase, SupplierPayment, PaymentMethod } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { Badge } from "../common/Badge";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { Pagination } from "../common/Pagination";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { PaymentMethodSelect } from "../common/PaymentMethodSelect";
import { getDefaultBankPaymentMethod } from "../../lib/bankAccounts";
import {
  formatCurrency,
  formatExactCurrency,
  formatNumber,
  formatDateWithDay,
  formatShortDateWithDay,
  formatTime,
  formatGregorianDateWithDay,
  todayISO,
  copyReceiptText,
  normalizeEntityKey,
  normalizeEntityName,
  chooseBetterDisplayCase,
  canonicalizeEntityName,
} from "../../lib/format";
import { getCompanyPrintDetails } from "../../lib/constants";
import { notifySuccess } from "../../lib/notify";
import { AutocompleteInput } from "../common/AutocompleteInput";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
  saveKvMirror,
} from "../../lib/draftStorage";
import { compareByDate, sortByDateOrder, type DateSortOrder } from "../../lib/dateSort";
import { APP_EXTRAS_RESTORED_EVENT } from "../../lib/backupExtras";
import {
  computePumicePurchasePriceChanges,
  getPumicePurchaseLivePriceComparison,
} from "../../lib/priceChange";
import { groupSupplierPayments } from "../../lib/supplierPaymentGrouping";

const PUMICE_LAST_INPUT_KEY = "app_pumice_last_input_v1";
const PUMICE_VENDORS_KEY = "app_pumice_saved_vendors_v1";

interface SavedPumiceVendor {
  id: string;
  owner_name: string;
  supplier_driver_name: string;
  truck_plate_number: string;
  material_place: string;
  default_unit_price?: number;
  machine_id?: string;
}

interface LastPumiceInput {
  machine_id?: string;
  owner_name?: string;
  supplier_driver_name?: string;
  truck_plate_number?: string;
  material_place?: string;
  quantity_trucks?: number | string;
  unit_price?: number | string;
  payment_status?: "Paid" | "Partial" | "Credit";
  notes?: string;
}

interface PumiceVendorSummary {
  vendor_name: string;
  purchasesCount: number;
  places: string[];
  drivers: string[];
  plates: string[];
  qtyByUnit: Record<string, number>;
  totalAmount: number;
  paidAmount: number;
  balance: number;
  lastDate: string;
  savedPreset?: SavedPumiceVendor;
}

function getVendorName(p: PumicePurchase): string {
  return normalizeEntityName(p.owner_name) || normalizeEntityName(p.supplier_driver_name) || "Unknown Vendor";
}

function getSavedVendorDisplayName(v: SavedPumiceVendor): string {
  return normalizeEntityName(v.owner_name) || normalizeEntityName(v.supplier_driver_name) || "Unknown Vendor";
}

function getPurchasePaymentInfo(p: PumicePurchase) {
  const status: "Paid" | "Partial" | "Credit" = p.payment_status || "Paid";
  const paid =
    p.paid_amount !== undefined
      ? Number(p.paid_amount)
      : status === "Credit"
      ? 0
      : Number(p.total_price) || 0;
  const total = Number(p.total_price) || 0;
  const balance = Math.max(0, total - paid);
  return { status, paid, balance };
}

function loadSavedVendors(): SavedPumiceVendor[] {
  try {
    const raw = localStorage.getItem(PUMICE_VENDORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedVendors(list: SavedPumiceVendor[]) {
  try {
    localStorage.setItem(PUMICE_VENDORS_KEY, JSON.stringify(list));
    saveKvMirror(PUMICE_VENDORS_KEY, list);
  } catch {
    // ignore storage quota errors
  }
}

function loadLastPumiceInput(): LastPumiceInput | null {
  try {
    const raw = localStorage.getItem(PUMICE_LAST_INPUT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function persistLastPumiceInput(data: LastPumiceInput) {
  try {
    localStorage.setItem(PUMICE_LAST_INPUT_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function PumicePurchaseView() {
  const {
    company,
    pumicePurchases = [],
    supplierPayments = [],
    machines = [],
    addPumicePurchase,
    addPumicePurchasesBatch,
    updatePumicePurchase,
    updatePumiceVendor,
    payPumicePurchase,
    payPumiceVendorBalance,
    deletePumicePurchase,
    deletePumicePurchasesBulk,
  } = useData();

  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);

  const defaultMachineId = machines[0]?.id || "m-1";

  const initialPumiceDraft = useMemo(() => loadDraft<any>("pumice_purchase"), []);
  const [activeTab, setActiveTab] = useState<"deliveries" | "vendors">("deliveries");
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialPumiceDraft?.isOpen));
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(
    () => initialPumiceDraft?.data?.editingPurchaseId ?? null
  );
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialPumiceDraft?.isOpen));
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendorTarget, setEditingVendorTarget] = useState<{
    oldVendorName: string;
    oldDriverName?: string;
    oldPlate?: string;
    oldPlace?: string;
    savedPresetId?: string;
  } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [paymentFilter, setPaymentFilter] = useState<string>("all");
  const [machineFilter, setMachineFilter] = useState<string>("all");
  const [vendorFilter, setVendorFilter] = useState<string>("all");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");

  // Saved Vendor/Supplier Directory (persisted in localStorage + merged with deliveries)
  const [savedVendors, setSavedVendors] = useState<SavedPumiceVendor[]>(() => loadSavedVendors());
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>("");

  // Vendor Ledger Modal State
  const [ledgerVendorName, setLedgerVendorName] = useState<string | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<"unpaid" | "all">("unpaid");

  // Pay Single Purchase or Full Vendor Balance Modal State
  const [payingPurchase, setPayingPurchase] = useState<PumicePurchase | null>(null);
  const [payingVendor, setPayingVendor] = useState<PumiceVendorSummary | null>(null);
  const [payAmountInput, setPayAmountInput] = useState<number | "">("");
  const [payMethodInput, setPayMethodInput] = useState<PaymentMethod | "">("");
  const [payRefInput, setPayRefInput] = useState<string>("");

  // Isolate printable modal during window.print()
  useEffect(() => {
    if (ledgerVendorName) {
      setLedgerFilter("unpaid");
      document.body.classList.add("modal-print-active");
    } else {
      document.body.classList.remove("modal-print-active");
    }
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, [ledgerVendorName]);

  interface PumiceEntryRow {
    machine_id: string;
    supplier_driver_name: string;
    truck_plate_number: string;
    material_place: string;
    quantity_trucks: number | "";
    unit_price: number | "";
  }

  const [formData, setFormData] = useState<{
    date: string;
    owner_name: string;
    entries: PumiceEntryRow[];
    payment_status: "Paid" | "Partial" | "Credit" | "";
    paid_amount: number | "";
    payment_method: PaymentMethod | "";
    reference_no: string;
    notes: string;
  }>(() =>
    initialPumiceDraft?.data?.formData || {
      date: todayISO(),
      owner_name: "",
      entries: [
        {
          machine_id: "",
          supplier_driver_name: "",
          truck_plate_number: "",
          material_place: "",
          quantity_trucks: 1,
          unit_price: "",
        },
      ],
      payment_status: "",
      paid_amount: "",
      payment_method: getDefaultBankPaymentMethod(company),
      reference_no: "",
      notes: "",
    }
  );

  useEffect(() => {
    const handleHydrated = () => {
      try {
        const refreshed = loadSavedVendors();
        if (refreshed.length > 0) setSavedVendors(refreshed);
      } catch {}
      if (!modalOpen) {
        const d = loadDraft<any>("pumice_purchase");
        if (d?.isOpen && d.data?.formData) {
          setEditingPurchaseId(d.data.editingPurchaseId ?? null);
          setSelectedPresetKey(d.data.selectedPresetKey ?? "");
          setFormData(d.data.formData);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    const handleRestored = () => {
      setSavedVendors(loadSavedVendors());
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    window.addEventListener(APP_EXTRAS_RESTORED_EVENT, handleRestored);
    return () => {
      window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
      window.removeEventListener(APP_EXTRAS_RESTORED_EVENT, handleRestored);
    };
  }, [modalOpen]);

  const priceChangeMap = useMemo(
    () => computePumicePurchasePriceChanges(pumicePurchases),
    [pumicePurchases]
  );

  useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "pumice_purchase",
      { editingPurchaseId, selectedPresetKey, formData },
      {
        isOpen: true,
        summary: formData.owner_name?.trim() || formData.entries?.[0]?.supplier_driver_name?.trim() || "Draft",
      }
    );
  }, [modalOpen, editingPurchaseId, selectedPresetKey, formData]);

  const closePumiceModal = () => {
    setModalOpen(false);
    setEditingPurchaseId(null);
    setDraftRecovered(false);
    clearDraft("pumice_purchase");
  };

  const [vendorFormData, setVendorFormData] = useState({
    owner_name: "",
    supplier_driver_name: "",
    truck_plate_number: "",
    material_place: "",
    default_unit_price: "" as unknown as number,
    machine_id: "",
  });

  const [formError, setFormError] = useState<string | null>(null);
  const [vendorFormError, setVendorFormError] = useState<string | null>(null);

  const getMachineCode = (machineId?: string) => {
    if (!machineId) return machines[0]?.code || "M1";
    const found = machines.find((m) => m.id === machineId);
    if (found) return found.code;
    if (machineId === "m-1") return "M1";
    if (machineId === "m-2") return "M2";
    if (machineId === "m-3") return "M3";
    return machines[0]?.code || "M1";
  };

  const liveTotalTrips = useMemo(() => {
    return formData.entries.reduce((sum, entry) => sum + (Number(entry.quantity_trucks) || 0), 0);
  }, [formData.entries]);

  const liveTotalPrice = useMemo(() => {
    return formData.entries.reduce(
      (sum, entry) => sum + (Number(entry.quantity_trucks) || 0) * (Number(entry.unit_price) || 0),
      0
    );
  }, [formData.entries]);

  const livePaidAmount = useMemo(() => {
    if (formData.payment_status === "Paid") return liveTotalPrice;
    if (formData.payment_status === "Credit" || !formData.payment_status) return 0;
    return Math.min(liveTotalPrice, Math.max(0, Number(formData.paid_amount) || 0));
  }, [formData.payment_status, formData.paid_amount, liveTotalPrice]);

  const liveRemainingCredit = useMemo(() => {
    return Math.max(0, liveTotalPrice - livePaidAmount);
  }, [liveTotalPrice, livePaidAmount]);

  // Combined Quick-Pull Vendor/Supplier Presets (Saved Directory + Historical Purchases)
  const autoPullPresets = useMemo<SavedPumiceVendor[]>(() => {
    const map = new Map<string, SavedPumiceVendor>();

    // First seed from historical purchases (oldest to newest so latest details win)
    for (let i = pumicePurchases.length - 1; i >= 0; i--) {
      const p = pumicePurchases[i];
      const vKey = normalizeEntityKey(getVendorName(p));
      const driver = normalizeEntityName(p.supplier_driver_name);
      const plate = (p.truck_plate_number || "").trim().toUpperCase();
      const key = `${vKey}|${driver.toLowerCase()}|${plate}`;
      map.set(key, {
        id: `hist-${p.id}`,
        owner_name: normalizeEntityName(p.owner_name),
        supplier_driver_name: driver,
        truck_plate_number: plate,
        material_place: normalizeEntityName(p.material_place),
        default_unit_price: Number(p.unit_price) || undefined,
        machine_id: p.machine_id || defaultMachineId,
      });
    }

    // Override / add explicitly saved vendors
    savedVendors.forEach((sv) => {
      const vKey = normalizeEntityKey(getSavedVendorDisplayName(sv));
      const driverKey = normalizeEntityKey(sv.supplier_driver_name);
      const plate = (sv.truck_plate_number || "").trim().toUpperCase();
      const key = `${vKey}|${driverKey}|${plate}`;
      map.set(key, {
        ...sv,
        owner_name: normalizeEntityName(sv.owner_name),
        supplier_driver_name: normalizeEntityName(sv.supplier_driver_name),
        material_place: normalizeEntityName(sv.material_place),
      });
    });

    return Array.from(map.values()).sort((a, b) =>
      getSavedVendorDisplayName(a).localeCompare(getSavedVendorDisplayName(b))
    );
  }, [pumicePurchases, savedVendors, defaultMachineId]);

  // Aggregate Vendor Ledger Summaries (case-insensitive & space-normalized)
  const vendorList = useMemo<PumiceVendorSummary[]>(() => {
    const map = new Map<string, PumiceVendorSummary>();

    pumicePurchases.forEach((p: PumicePurchase) => {
      const vName = getVendorName(p);
      const key = normalizeEntityKey(vName);
      const payInfo = getPurchasePaymentInfo(p);
      const qty = Number(p.quantity_trucks) || 0;
      const place = normalizeEntityName(p.material_place);
      const driver = normalizeEntityName(p.supplier_driver_name);
      const plate = (p.truck_plate_number || "").trim().toUpperCase();

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          vendor_name: vName,
          purchasesCount: 1,
          places: place ? [place] : [],
          drivers: driver ? [driver] : [],
          plates: plate ? [plate] : [],
          qtyByUnit: { Trip: qty },
          totalAmount: Number(p.total_price) || 0,
          paidAmount: payInfo.paid,
          balance: payInfo.balance,
          lastDate: p.date,
        });
      } else {
        existing.vendor_name = chooseBetterDisplayCase(existing.vendor_name, vName);
        existing.purchasesCount += 1;
        if (place && !existing.places.some((pl) => normalizeEntityKey(pl) === normalizeEntityKey(place))) {
          existing.places.push(place);
        }
        if (driver && !existing.drivers.some((dr) => normalizeEntityKey(dr) === normalizeEntityKey(driver))) {
          existing.drivers.push(driver);
        }
        if (plate && !existing.plates.includes(plate)) existing.plates.push(plate);
        existing.qtyByUnit.Trip = (existing.qtyByUnit.Trip || 0) + qty;
        existing.totalAmount += Number(p.total_price) || 0;
        existing.paidAmount += payInfo.paid;
        existing.balance += payInfo.balance;
        if (p.date > existing.lastDate) existing.lastDate = p.date;
      }
    });

    savedVendors.forEach((sv) => {
      const vName = getSavedVendorDisplayName(sv);
      const key = normalizeEntityKey(vName);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          vendor_name: vName,
          purchasesCount: 0,
          places: sv.material_place ? [normalizeEntityName(sv.material_place)] : [],
          drivers: sv.supplier_driver_name ? [normalizeEntityName(sv.supplier_driver_name)] : [],
          plates: sv.truck_plate_number ? [sv.truck_plate_number] : [],
          qtyByUnit: { Trip: 0 },
          totalAmount: 0,
          paidAmount: 0,
          balance: 0,
          lastDate: "",
          savedPreset: sv,
        });
      } else {
        existing.savedPreset = sv;
      }
    });

    return Array.from(map.values()).sort((a, b) => b.balance - a.balance || b.totalAmount - a.totalAmount);
  }, [pumicePurchases, savedVendors]);

  // Unique autocomplete suggestions (deduplicated case-insensitively)
  const existingPlaces = useMemo(() => {
    const map = new Map<string, string>();
    const add = (val?: string) => {
      const clean = normalizeEntityName(val);
      if (!clean) return;
      const k = clean.toLowerCase();
      map.set(k, chooseBetterDisplayCase(map.get(k), clean));
    };
    pumicePurchases.forEach((p: PumicePurchase) => add(p.material_place));
    savedVendors.forEach((sv) => add(sv.material_place));
    return Array.from(map.values()).sort();
  }, [pumicePurchases, savedVendors]);

  const existingOwners = useMemo(() => {
    const map = new Map<string, string>();
    const add = (val?: string) => {
      const clean = normalizeEntityName(val);
      if (!clean) return;
      const k = clean.toLowerCase();
      map.set(k, chooseBetterDisplayCase(map.get(k), clean));
    };
    pumicePurchases.forEach((p: PumicePurchase) => add(p.owner_name));
    savedVendors.forEach((sv) => add(sv.owner_name));
    return Array.from(map.values()).sort();
  }, [pumicePurchases, savedVendors]);

  const existingDrivers = useMemo(() => {
    const map = new Map<string, string>();
    const add = (val?: string) => {
      const clean = normalizeEntityName(val);
      if (!clean) return;
      const k = clean.toLowerCase();
      map.set(k, chooseBetterDisplayCase(map.get(k), clean));
    };
    pumicePurchases.forEach((p: PumicePurchase) => add(p.supplier_driver_name));
    savedVendors.forEach((sv) => add(sv.supplier_driver_name));
    return Array.from(map.values()).sort();
  }, [pumicePurchases, savedVendors]);

  const existingPlates = useMemo(() => {
    const set = new Set<string>();
    pumicePurchases.forEach((p: PumicePurchase) => {
      const pl = (p.truck_plate_number || "").trim().toUpperCase();
      if (pl) set.add(pl);
    });
    savedVendors.forEach((sv) => {
      if (sv.truck_plate_number?.trim()) set.add(sv.truck_plate_number.trim().toUpperCase());
    });
    return Array.from(set).sort();
  }, [pumicePurchases, savedVendors]);

  const formatVendorQty = (v: PumiceVendorSummary) => {
    const totalQty = Object.values(v.qtyByUnit).reduce((acc, q) => acc + q, 0);
    return `${formatNumber(totalQty)} ${totalQty === 1 ? "Trip" : "Trips"}`;
  };

  // Active Vendor Ledger Details
  const activeLedgerVendor = useMemo(() => {
    if (!ledgerVendorName) return null;
    const cleanKey = normalizeEntityKey(ledgerVendorName);
    const summary = vendorList.find((v) => normalizeEntityKey(v.vendor_name) === cleanKey);
    const purchases = sortByDateOrder(
      pumicePurchases.filter((p: PumicePurchase) => normalizeEntityKey(getVendorName(p)) === cleanKey),
      (p) => p.date,
      "desc",
      (p) => p.created_at
    );
    const unpaidPurchases = purchases.filter((p: PumicePurchase) => getPurchasePaymentInfo(p).balance > 0);
    const purchaseIds = new Set(purchases.map((p) => p.id));

    const recordedPayments = sortByDateOrder(
      supplierPayments.filter((sp: SupplierPayment) => {
        if (sp.purchase_id && purchaseIds.has(sp.purchase_id)) return true;
        const spKey = normalizeEntityKey(sp.supplier_name);
        if (sp.material_name === "Pumice" && spKey === cleanKey) return true;
        if (
          !sp.material_name &&
          (sp.notes || "").startsWith("Pumice delivery payment") &&
          (spKey === cleanKey || spKey.startsWith(cleanKey + " / "))
        ) {
          return true;
        }
        return false;
      }),
      (sp) => sp.date,
      "desc",
      (sp) => sp.created_at
    );

    const groupedPayments = sortByDateOrder(
      groupSupplierPayments(recordedPayments, [], purchases),
      (g) => g.date,
      "desc",
      (g) => g.createdAt
    );

    return {
      summary,
      purchases,
      unpaidPurchases,
      recordedPayments,
      groupedPayments,
    };
  }, [ledgerVendorName, vendorList, pumicePurchases, supplierPayments, getPurchasePaymentInfo]);

  const buildVendorStatementText = (v: PumiceVendorSummary) => {
    return [
      `${companyName.toUpperCase()} — Pumice Vendor Statement`,
      `Tel: ${companyPhone} · ${companyAddress}`,
      companyTin ? `TIN: ${companyTin}` : null,
      `Vendor: ${v.vendor_name}`,
      v.places.length > 0 ? `Material Places: ${v.places.join(", ")}` : null,
      `Total Deliveries: ${formatVendorQty(v)} (${v.purchasesCount} records)`,
      `Total Purchase Value: ${formatExactCurrency(v.totalAmount)}`,
      `Total Paid: ${formatExactCurrency(v.paidAmount)}`,
      `Balance Due: ${formatExactCurrency(v.balance)}`,
      `Date: ${formatDateWithDay(todayISO())}`,
      `Tel: ${companyPhone}`,
    ]
      .filter(Boolean)
      .join("\n");
  };

  const upsertSavedVendor = (vendor: Omit<SavedPumiceVendor, "id">) => {
    const cleanOwner = canonicalizeEntityName(vendor.owner_name, existingOwners);
    const cleanDriver = canonicalizeEntityName(vendor.supplier_driver_name, existingDrivers);
    const cleanPlace = canonicalizeEntityName(vendor.material_place, existingPlaces);
    const vKey = normalizeEntityKey(cleanOwner || cleanDriver);
    if (!vKey) return;
    const driverKey = normalizeEntityKey(cleanDriver);
    const plate = (vendor.truck_plate_number || "").trim().toUpperCase();

    setSavedVendors((prev) => {
      const idx = prev.findIndex((item) => {
        const iKey = normalizeEntityKey(getSavedVendorDisplayName(item));
        const iDriverKey = normalizeEntityKey(item.supplier_driver_name);
        const iPlate = (item.truck_plate_number || "").trim().toUpperCase();
        return iKey === vKey && iDriverKey === driverKey && iPlate === plate;
      });
      let updated: SavedPumiceVendor[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          owner_name: cleanOwner,
          supplier_driver_name: cleanDriver,
          truck_plate_number: plate,
          material_place: cleanPlace,
          default_unit_price: vendor.default_unit_price || updated[idx].default_unit_price,
          machine_id: vendor.machine_id || updated[idx].machine_id,
        };
      } else {
        updated = [
          {
            id: "pv-" + Math.random().toString(36).substring(2, 9),
            owner_name: cleanOwner,
            supplier_driver_name: cleanDriver,
            truck_plate_number: plate,
            material_place: cleanPlace,
            default_unit_price: vendor.default_unit_price,
            machine_id: vendor.machine_id,
          },
          ...prev,
        ];
      }
      persistSavedVendors(updated);
      return updated;
    });
  };

  const handleDeleteSavedVendor = (vendorId: string) => {
    setSavedVendors((prev) => {
      const updated = prev.filter((item) => item.id !== vendorId);
      persistSavedVendors(updated);
      return updated;
    });
    notifySuccess("Vendor removed from saved supplier directory.");
  };

  // Remember previous input when opening Record Pumice Purchase modal
  const handleOpenAdd = (preset?: SavedPumiceVendor) => {
    setEditingPurchaseId(null);
    setDraftRecovered(false);
    const last = loadLastPumiceInput();
    if (preset) {
      setSelectedPresetKey(preset.id);
      setFormData({
        date: todayISO(),
        owner_name: preset.owner_name || "",
        entries: [
          {
            machine_id: preset.machine_id || "",
            supplier_driver_name: preset.supplier_driver_name || "",
            truck_plate_number: preset.truck_plate_number || "",
            material_place: preset.material_place || "",
            quantity_trucks: 1,
            unit_price: preset.default_unit_price ?? (last?.unit_price ? Number(last.unit_price) : ""),
          },
        ],
        payment_status: "",
        paid_amount: "",
        payment_method: getDefaultBankPaymentMethod(company),
        reference_no: "",
        notes: "",
      });
    } else if (last) {
      setSelectedPresetKey("");
      setFormData({
        date: todayISO(),
        owner_name: last.owner_name || "",
        entries: [
          {
            machine_id: "",
            supplier_driver_name: last.supplier_driver_name || "",
            truck_plate_number: last.truck_plate_number || "",
            material_place: last.material_place || "",
            quantity_trucks: 1,
            unit_price: last.unit_price ? Number(last.unit_price) : "",
          },
        ],
        payment_status: "",
        paid_amount: "",
        payment_method: getDefaultBankPaymentMethod(company),
        reference_no: "",
        notes: "",
      });
    } else {
      setSelectedPresetKey("");
      setFormData({
        date: todayISO(),
        owner_name: "",
        entries: [
          {
            machine_id: "",
            supplier_driver_name: "",
            truck_plate_number: "",
            material_place: "",
            quantity_trucks: 1,
            unit_price: "",
          },
        ],
        payment_status: "",
        paid_amount: "",
        payment_method: getDefaultBankPaymentMethod(company),
        reference_no: "",
        notes: "",
      });
    }
    setFormError(null);
    setModalOpen(true);
  };

  // Open a new purchase modal pre-filled with a delivery row's vendor (quick + from list)
  const handleOpenAddForVendor = (p: PumicePurchase) => {
    setEditingPurchaseId(null);
    setDraftRecovered(false);
    setSelectedPresetKey("");
    setFormData({
      date: todayISO(),
      owner_name: p.owner_name || p.supplier_driver_name || "",
      entries: [
        {
          machine_id: "",
          supplier_driver_name: "",
          truck_plate_number: "",
          material_place: p.material_place || "",
          quantity_trucks: 1,
          unit_price: Number(p.unit_price) || "",
        },
      ],
      payment_status: "",
      paid_amount: "",
      payment_method: getDefaultBankPaymentMethod(company),
      reference_no: "",
      notes: "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  useShortcutNew(() => handleOpenAdd());

  const handleOpenEdit = (p: PumicePurchase) => {
    const payInfo = getPurchasePaymentInfo(p);
    setEditingPurchaseId(p.id);
    setDraftRecovered(false);
    setSelectedPresetKey("");
    setFormData({
      date: p.date,
      owner_name: p.owner_name || "",
      entries: [
        {
          machine_id: p.machine_id || defaultMachineId,
          supplier_driver_name: p.supplier_driver_name || "",
          truck_plate_number: p.truck_plate_number || "",
          material_place: p.material_place || "",
          quantity_trucks: Number(p.quantity_trucks) || 1,
          unit_price: p.unit_price,
        },
      ],
      payment_status: payInfo.status,
      paid_amount: payInfo.status === "Partial" ? payInfo.paid : "",
      payment_method: p.payment_method || getDefaultBankPaymentMethod(company),
      reference_no: p.reference_no || "",
      notes: p.notes || "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleClearModalFields = () => {
    setSelectedPresetKey("");
    setFormData({
      date: todayISO(),
      owner_name: "",
      entries: [
        {
          machine_id: "",
          supplier_driver_name: "",
          truck_plate_number: "",
          material_place: "",
          quantity_trucks: 1,
          unit_price: "",
        },
      ],
      payment_status: "",
      paid_amount: "",
      payment_method: getDefaultBankPaymentMethod(company),
      reference_no: "",
      notes: "",
    });
  };

  const handlePullVendorPreset = (presetId: string) => {
    setSelectedPresetKey(presetId);
    if (!presetId) return;
    const found = autoPullPresets.find((p) => p.id === presetId);
    if (!found) return;
    setFormData((prev) => {
      const updatedEntries = [...prev.entries];
      const first = updatedEntries[0] || {
        machine_id: "",
        supplier_driver_name: "",
        truck_plate_number: "",
        material_place: "",
        quantity_trucks: 1,
        unit_price: "",
      };
      updatedEntries[0] = {
        ...first,
        machine_id: found.machine_id || first.machine_id,
        supplier_driver_name: found.supplier_driver_name || "",
        truck_plate_number: found.truck_plate_number || "",
        material_place: found.material_place || first.material_place,
        unit_price: found.default_unit_price !== undefined ? found.default_unit_price : first.unit_price,
      };
      return {
        ...prev,
        owner_name: found.owner_name || getSavedVendorDisplayName(found),
        entries: updatedEntries,
      };
    });
  };

  // Add another truck / trip purchase row for the same vendor (e.g. brings 2 trucks at once)
  const handleAddVendorPurchaseEntry = () => {
    setFormData((prev) => {
      const lastEntry = prev.entries[prev.entries.length - 1];
      const ownerKey = normalizeEntityKey(prev.owner_name);
      const usedPlates = new Set(
        prev.entries.map((e) => (e.truck_plate_number || "").trim().toUpperCase()).filter(Boolean)
      );
      const usedDrivers = new Set(
        prev.entries.map((e) => normalizeEntityKey(e.supplier_driver_name)).filter(Boolean)
      );

      // Try finding another saved truck/driver under the same vendor name
      const anotherVendorPreset = ownerKey
        ? autoPullPresets.find((preset) => {
            const pOwnerKey = normalizeEntityKey(getSavedVendorDisplayName(preset));
            if (pOwnerKey !== ownerKey) return false;
            const plate = (preset.truck_plate_number || "").trim().toUpperCase();
            const drvKey = normalizeEntityKey(preset.supplier_driver_name);
            if (plate && !usedPlates.has(plate)) return true;
            if (drvKey && !usedDrivers.has(drvKey)) return true;
            return false;
          })
        : undefined;

      const nextRow: PumiceEntryRow = {
        machine_id: anotherVendorPreset?.machine_id || "",
        supplier_driver_name: anotherVendorPreset?.supplier_driver_name || "",
        truck_plate_number: anotherVendorPreset?.truck_plate_number || "",
        material_place: anotherVendorPreset?.material_place || lastEntry?.material_place || "",
        quantity_trucks: 1,
        unit_price:
          anotherVendorPreset?.default_unit_price !== undefined
            ? anotherVendorPreset.default_unit_price
            : lastEntry?.unit_price ?? "",
      };

      return {
        ...prev,
        entries: [...prev.entries, nextRow],
      };
    });
  };

  const handleRemovePurchaseEntry = (index: number) => {
    setFormData((prev) => {
      if (prev.entries.length <= 1) return prev;
      return {
        ...prev,
        entries: prev.entries.filter((_, idx) => idx !== index),
      };
    });
  };

  const handleUpdatePurchaseEntry = (index: number, patch: Partial<PumiceEntryRow>) => {
    setFormData((prev) => ({
      ...prev,
      entries: prev.entries.map((entry, idx) => (idx === index ? { ...entry, ...patch } : entry)),
    }));
  };

  const handleSelectEntryPreset = (index: number, preset: SavedPumiceVendor) => {
    setFormData((prev) => ({
      ...prev,
      owner_name: prev.owner_name.trim() ? prev.owner_name : preset.owner_name || getSavedVendorDisplayName(preset),
      entries: prev.entries.map((entry, idx) =>
        idx === index
          ? {
              ...entry,
              machine_id: preset.machine_id || entry.machine_id,
              supplier_driver_name: preset.supplier_driver_name || getSavedVendorDisplayName(preset),
              truck_plate_number: preset.truck_plate_number || entry.truck_plate_number,
              material_place: preset.material_place || entry.material_place,
              unit_price: preset.default_unit_price !== undefined ? preset.default_unit_price : entry.unit_price,
            }
          : entry
      ),
    }));
  };

  const handleOpenAddVendorModal = () => {
    setEditingVendorTarget(null);
    setVendorFormData({
      owner_name: "",
      supplier_driver_name: "",
      truck_plate_number: "",
      material_place: "",
      default_unit_price: "" as unknown as number,
      machine_id: "",
    });
    setVendorFormError(null);
    setVendorModalOpen(true);
  };

  const handleOpenEditVendorModal = (v: PumiceVendorSummary) => {
    setEditingVendorTarget({
      oldVendorName: v.vendor_name,
      oldDriverName: v.savedPreset?.supplier_driver_name || v.drivers[0] || "",
      oldPlate: v.savedPreset?.truck_plate_number || v.plates[0] || "",
      oldPlace: v.savedPreset?.material_place || v.places[0] || "",
      savedPresetId: v.savedPreset?.id,
    });
    setVendorFormData({
      owner_name: v.vendor_name || "",
      supplier_driver_name: v.savedPreset?.supplier_driver_name || v.drivers[0] || "",
      truck_plate_number: v.savedPreset?.truck_plate_number || v.plates[0] || "",
      material_place: v.savedPreset?.material_place || v.places[0] || "",
      default_unit_price: v.savedPreset?.default_unit_price ?? ("" as unknown as number),
      machine_id: v.savedPreset?.machine_id || "",
    });
    setVendorFormError(null);
    setVendorModalOpen(true);
  };

  const handleSaveVendorOnly = (e: React.FormEvent) => {
    e.preventDefault();
    setVendorFormError(null);
    const cleanOwner = normalizeEntityName(vendorFormData.owner_name);
    const cleanDriver = normalizeEntityName(vendorFormData.supplier_driver_name);
    const cleanPlate = vendorFormData.truck_plate_number.trim().toUpperCase();
    const cleanPlace = normalizeEntityName(vendorFormData.material_place);

    if (!cleanOwner && !cleanDriver) {
      setVendorFormError("Please enter either an Owner/Vendor Name or Supplier/Driver Name.");
      return;
    }

    if (editingVendorTarget) {
      const targetVendorName = cleanOwner || cleanDriver;
      const oldKey = normalizeEntityKey(editingVendorTarget.oldVendorName);
      const ok = updatePumiceVendor(editingVendorTarget.oldVendorName, {
        owner_name: targetVendorName,
        supplier_driver_name: cleanDriver,
        truck_plate_number: cleanPlate,
        material_place: cleanPlace,
        old_driver_name: editingVendorTarget.oldDriverName,
        old_plate: editingVendorTarget.oldPlate,
        old_place: editingVendorTarget.oldPlace,
      });

      if (!ok) return;

      // Also sync saved vendor directory entries matching the old vendor
      setSavedVendors((prev) => {
        let matched = false;
        const next = prev.map((sv) => {
          const isMatch =
            (editingVendorTarget.savedPresetId && sv.id === editingVendorTarget.savedPresetId) ||
            normalizeEntityKey(getSavedVendorDisplayName(sv)) === oldKey;
          if (!isMatch) return sv;
          matched = true;
          return {
            ...sv,
            owner_name: targetVendorName,
            supplier_driver_name: cleanDriver || sv.supplier_driver_name,
            truck_plate_number: cleanPlate || sv.truck_plate_number,
            material_place: cleanPlace || sv.material_place,
            default_unit_price: Number(vendorFormData.default_unit_price) || sv.default_unit_price,
            machine_id: vendorFormData.machine_id || sv.machine_id,
          };
        });
        if (!matched) {
          next.unshift({
            id: "pv-" + Math.random().toString(36).substring(2, 9),
            owner_name: targetVendorName,
            supplier_driver_name: cleanDriver,
            truck_plate_number: cleanPlate,
            material_place: cleanPlace,
            default_unit_price: Number(vendorFormData.default_unit_price) || undefined,
            machine_id: vendorFormData.machine_id || defaultMachineId,
          });
        }
        persistSavedVendors(next);
        return next;
      });

      if (vendorFilter !== "all" && normalizeEntityKey(vendorFilter) === oldKey) {
        setVendorFilter(targetVendorName);
      }
      if (ledgerVendorName && normalizeEntityKey(ledgerVendorName) === oldKey) {
        setLedgerVendorName(targetVendorName);
      }

      setVendorModalOpen(false);
      setEditingVendorTarget(null);
      return;
    }

    upsertSavedVendor({
      owner_name: cleanOwner,
      supplier_driver_name: cleanDriver,
      truck_plate_number: cleanPlate,
      material_place: cleanPlace,
      default_unit_price: Number(vendorFormData.default_unit_price) || undefined,
      machine_id: vendorFormData.machine_id || defaultMachineId,
    });
    notifySuccess("Pumice vendor / supplier saved to directory.");
    setVendorModalOpen(false);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (formData.entries.length === 0) {
      setFormError("Please include at least 1 pumice delivery entry.");
      return;
    }

    if (!formData.payment_status) {
      setFormError("Please select a Payment Status.");
      return;
    }
    if (formData.payment_status !== "Credit" && !formData.payment_method) {
      setFormError("Please select a Payment Method.");
      return;
    }

    for (let i = 0; i < formData.entries.length; i++) {
      const entry = formData.entries[i];
      const qty = Number(entry.quantity_trucks) || 0;
      const unitPrice = Number(entry.unit_price) || 0;
      const prefix = formData.entries.length > 1 ? `Truck #${i + 1}: ` : "";
      if (!entry.machine_id) {
        setFormError(`${prefix}Please select a Machine.`);
        return;
      }
      if (qty <= 0) {
        setFormError(`${prefix}Please enter a valid Trip quantity greater than 0.`);
        return;
      }
      if (unitPrice <= 0) {
        setFormError(`${prefix}Please enter a valid price per trip.`);
        return;
      }
      if (!entry.supplier_driver_name.trim()) {
        setFormError(`${prefix}Supplier / Driver Name is required.`);
        return;
      }
      if (!entry.material_place.trim()) {
        setFormError(`${prefix}Place of the Material is required.`);
        return;
      }
    }

    const cleanOwner = canonicalizeEntityName(formData.owner_name, existingOwners);
    const resolvedPaymentStatus = formData.payment_status;

    if (editingPurchaseId) {
      const first = formData.entries[0];
      const qty = Number(first.quantity_trucks) || 1;
      const unitPrice = Number(first.unit_price) || 0;
      const total = qty * unitPrice;
      const cleanDriver = canonicalizeEntityName(first.supplier_driver_name, existingDrivers);
      const cleanPlate = first.truck_plate_number.trim().toUpperCase();
      const cleanPlace = canonicalizeEntityName(first.material_place, existingPlaces);

      const ok = updatePumicePurchase(editingPurchaseId, {
        date: formData.date,
        machine_id: first.machine_id,
        owner_name: cleanOwner,
        supplier_driver_name: cleanDriver,
        truck_plate_number: cleanPlate,
        material_place: cleanPlace,
        quantity_trucks: qty,
        unit: "Trip",
        unit_price: unitPrice,
        total_price: total,
        payment_status: resolvedPaymentStatus,
        paid_amount: livePaidAmount,
        payment_method: (formData.payment_method || getDefaultBankPaymentMethod(company)) as PaymentMethod,
        reference_no: formData.reference_no.trim() || undefined,
        notes: formData.notes || "",
      });

      if (ok) {
        upsertSavedVendor({
          owner_name: cleanOwner,
          supplier_driver_name: cleanDriver,
          truck_plate_number: cleanPlate,
          material_place: cleanPlace,
          default_unit_price: unitPrice,
          machine_id: first.machine_id,
        });
        closePumiceModal();
      }
      return;
    }

    // Create 1 or multiple purchases (e.g. 2 trucks brought at once for the same vendor)
    let remainingPaid = resolvedPaymentStatus === "Partial" ? livePaidAmount : 0;
    const batchPayloads = formData.entries.map((entry) => {
      const qty = Number(entry.quantity_trucks) || 1;
      const unitPrice = Number(entry.unit_price) || 0;
      const lineTotal = qty * unitPrice;

      let linePaid = 0;
      let lineStatus: "Paid" | "Partial" | "Credit" = resolvedPaymentStatus;
      if (resolvedPaymentStatus === "Paid") {
        linePaid = lineTotal;
        lineStatus = "Paid";
      } else if (resolvedPaymentStatus === "Credit") {
        linePaid = 0;
        lineStatus = "Credit";
      } else {
        linePaid = Math.min(lineTotal, Math.max(0, remainingPaid));
        remainingPaid = Math.max(0, remainingPaid - linePaid);
        lineStatus = lineTotal - linePaid <= 0.01 ? "Paid" : linePaid > 0 ? "Partial" : "Credit";
      }

      const cleanDriver = canonicalizeEntityName(entry.supplier_driver_name, existingDrivers);
      const cleanPlate = entry.truck_plate_number.trim().toUpperCase();
      const cleanPlace = canonicalizeEntityName(entry.material_place, existingPlaces);

      return {
        date: formData.date,
        machine_id: entry.machine_id,
        owner_name: cleanOwner,
        supplier_driver_name: cleanDriver,
        truck_plate_number: cleanPlate,
        material_place: cleanPlace,
        quantity_trucks: qty,
        unit: "Trip" as const,
        unit_price: unitPrice,
        total_price: lineTotal,
        payment_status: lineStatus,
        paid_amount: linePaid,
        payment_method: (formData.payment_method || getDefaultBankPaymentMethod(company)) as PaymentMethod,
        reference_no: formData.reference_no.trim() || undefined,
        notes: formData.notes || "",
      };
    });

    const ok =
      batchPayloads.length === 1
        ? addPumicePurchase(batchPayloads[0])
        : addPumicePurchasesBatch(batchPayloads);

    if (ok) {
      const firstPayload = batchPayloads[0];
      persistLastPumiceInput({
        machine_id: firstPayload.machine_id,
        owner_name: firstPayload.owner_name,
        supplier_driver_name: firstPayload.supplier_driver_name,
        truck_plate_number: firstPayload.truck_plate_number,
        material_place: firstPayload.material_place,
        quantity_trucks: firstPayload.quantity_trucks,
        unit_price: firstPayload.unit_price,
        payment_status: formData.payment_status,
        notes: "",
      });
      batchPayloads.forEach((payload) => {
        upsertSavedVendor({
          owner_name: payload.owner_name,
          supplier_driver_name: payload.supplier_driver_name,
          truck_plate_number: payload.truck_plate_number,
          material_place: payload.material_place,
          default_unit_price: payload.unit_price,
          machine_id: payload.machine_id,
        });
      });
      closePumiceModal();
    }
  };

  const handleOpenPayPurchase = (p: PumicePurchase) => {
    setLedgerVendorName(null);
    setPayingVendor(null);
    setPayingPurchase(p);
    setPayAmountInput("");
    setPayMethodInput(getDefaultBankPaymentMethod(company));
    setPayRefInput(p.truck_plate_number || "");
  };

  const handleOpenPayVendor = (v: PumiceVendorSummary) => {
    setLedgerVendorName(null);
    setPayingPurchase(null);
    setPayingVendor(v);
    setPayAmountInput("");
    setPayMethodInput(getDefaultBankPaymentMethod(company));
    setPayRefInput("");
  };

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payAmountInput);
    if (!amt || amt <= 0 || !payMethodInput) return;

    if (payingPurchase) {
      const ok = payPumicePurchase(
        payingPurchase.id,
        amt,
        payMethodInput,
        payRefInput.trim() || undefined
      );
      if (ok) setPayingPurchase(null);
    } else if (payingVendor) {
      const ok = payPumiceVendorBalance(
        payingVendor.vendor_name,
        amt,
        payMethodInput,
        payRefInput.trim() || undefined
      );
      if (ok) setPayingVendor(null);
    }
  };

  // Filtered list
  const filtered = useMemo(() => {
    return pumicePurchases
      .filter((p: PumicePurchase) => {
        if (vendorFilter !== "all" && normalizeEntityKey(getVendorName(p)) !== normalizeEntityKey(vendorFilter)) {
          return false;
        }
        if (machineFilter !== "all") {
          const pMachine = p.machine_id || defaultMachineId;
          if (pMachine !== machineFilter) return false;
        }
        if (paymentFilter !== "all" && p.payment_status !== paymentFilter) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const matchOwner = (p.owner_name || "").toLowerCase().includes(q);
          const matchDriver = (p.supplier_driver_name || "").toLowerCase().includes(q);
          const matchPlate = (p.truck_plate_number || "").toLowerCase().includes(q);
          const matchPlace = (p.material_place || "").toLowerCase().includes(q);
          const matchNotes = (p.notes || "").toLowerCase().includes(q);
          if (!matchOwner && !matchDriver && !matchPlate && !matchPlace && !matchNotes) return false;
        }
        return true;
      })
      .sort((a, b) => compareByDate(a.date, b.date, dateSortOrder, a.created_at, b.created_at));
  }, [pumicePurchases, vendorFilter, machineFilter, paymentFilter, search, defaultMachineId, dateSortOrder]);

  // Filtered vendor list
  const filteredVendors = useMemo(() => {
    if (!search.trim()) return vendorList;
    const q = search.toLowerCase();
    return vendorList.filter(
      (v) =>
        v.vendor_name.toLowerCase().includes(q) ||
        v.places.some((pl) => pl.toLowerCase().includes(q)) ||
        v.drivers.some((d) => d.toLowerCase().includes(q)) ||
        v.plates.some((pl) => pl.toLowerCase().includes(q))
    );
  }, [vendorList, search]);

  // Summary Metrics (overall + separate per-machine totals)
  const summary = useMemo(() => {
    const totalCost = pumicePurchases.reduce((acc, p) => acc + (Number(p.total_price) || 0), 0);
    const totalPaid = pumicePurchases.reduce((acc, p) => acc + getPurchasePaymentInfo(p).paid, 0);
    const totalTrips = pumicePurchases.reduce((acc, p) => acc + (Number(p.quantity_trucks) || 0), 0);
    const totalOutstanding = Math.max(0, totalCost - totalPaid);

    const validIds = new Set(machines.map((m) => m.id));
    const machineMap = new Map<
      string,
      { id: string; code: string; name: string; trips: number; cost: number; records: number }
    >();
    machines.forEach((m) => {
      machineMap.set(m.id, {
        id: m.id,
        code: m.code,
        name: m.name,
        trips: 0,
        cost: 0,
        records: 0,
      });
    });

    pumicePurchases.forEach((p) => {
      const mId = p.machine_id && validIds.has(p.machine_id) ? p.machine_id : defaultMachineId;
      const bucket = machineMap.get(mId);
      const trips = Number(p.quantity_trucks) || 0;
      const cost = Number(p.total_price) || 0;
      if (bucket) {
        bucket.trips += trips;
        bucket.cost += cost;
        bucket.records += 1;
      } else {
        machineMap.set(mId, {
          id: mId,
          code: getMachineCode(mId),
          name: mId,
          trips,
          cost,
          records: 1,
        });
      }
    });

    return {
      totalCost,
      totalPaid,
      totalTrips,
      totalOutstanding,
      byMachine: Array.from(machineMap.values()),
    };
  }, [pumicePurchases, machines, defaultMachineId]);

  const filteredSummary = useMemo(() => {
    const validIds = new Set(machines.map((m) => m.id));
    const machineMap = new Map<string, { id: string; code: string; name: string; trips: number; cost: number }>();
    machines.forEach((m) => {
      machineMap.set(m.id, { id: m.id, code: m.code, name: m.name, trips: 0, cost: 0 });
    });
    let totalTrips = 0;
    let totalCost = 0;
    filtered.forEach((p) => {
      const trips = Number(p.quantity_trucks) || 0;
      const cost = Number(p.total_price) || 0;
      totalTrips += trips;
      totalCost += cost;
      const mId = p.machine_id && validIds.has(p.machine_id) ? p.machine_id : defaultMachineId;
      const bucket = machineMap.get(mId);
      if (bucket) {
        bucket.trips += trips;
        bucket.cost += cost;
      }
    });
    return {
      totalTrips,
      totalCost,
      byMachine: Array.from(machineMap.values()),
    };
  }, [filtered, machines, defaultMachineId]);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, safePage]);

  useEffect(() => {
    const validIds = new Set(pumicePurchases.map((p) => p.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [pumicePurchases]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleIds = useMemo(() => paginated.map((p) => p.id), [paginated]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const visibleSet = new Set(visibleIds);
        return prev.filter((id) => !visibleSet.has(id));
      }
      const next = new Set(prev);
      visibleIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Pumice Material Purchases"
        subtitle="Manage pumice trip deliveries by machine, material place, owner/vendor ledger, driver records, and plate numbers"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={handleOpenAddVendorModal}>
              + Add Vendor / Supplier
            </Button>
            <Button onClick={() => handleOpenAdd()}>
              + Record Pumice Purchase
            </Button>
          </div>
        }
      />

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Total Pumice Deliveries
          </span>
          <p className="text-lg sm:text-xl font-black text-foreground tabular-nums">
            {formatNumber(summary.totalTrips)} {summary.totalTrips === 1 ? "Trip" : "Trips"}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Across {pumicePurchases.length} delivery records
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Total Purchase Cost
          </span>
          <p className="text-lg sm:text-xl font-black text-foreground tabular-nums">
            {formatCurrency(summary.totalCost)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Accumulated pumice expenses
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Total Paid
          </span>
          <p className="text-lg sm:text-xl font-black text-emerald-600 tabular-nums">
            {formatCurrency(summary.totalPaid)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Bank transfer disbursements
          </span>
        </div>

        <div className="app-card p-4 space-y-1 border-red-500/20">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Vendor Balance Due
          </span>
          <p className="text-lg sm:text-xl font-black text-red-600 tabular-nums">
            {formatCurrency(summary.totalOutstanding)}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Across {vendorList.filter((v) => v.balance > 0).length} vendor(s) with balance
          </span>
        </div>
      </div>

      {/* Total Trips Separated by Machine */}
      {summary.byMachine.length > 0 && (
        <div className="app-card p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
              Total Pumice Trips by Machine ({formatNumber(summary.totalTrips)} Total {summary.totalTrips === 1 ? "Trip" : "Trips"})
            </span>
            {machineFilter !== "all" && (
              <button
                type="button"
                onClick={() => {
                  setMachineFilter("all");
                  setCurrentPage(1);
                }}
                className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
              >
                Show All Machines
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {summary.byMachine.map((m) => {
              const isSelected = activeTab === "deliveries" && machineFilter === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setActiveTab("deliveries");
                    setMachineFilter((prev) => (prev === m.id ? "all" : m.id));
                    setCurrentPage(1);
                  }}
                  className={`text-left p-3 rounded border transition cursor-pointer ${
                    isSelected
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900"
                      : "bg-slate-50/70 dark:bg-white/5 border-border/70 hover:border-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-black tracking-wide ${
                        isSelected ? "text-inherit" : "text-foreground"
                      }`}
                    >
                      {m.code} <span className="font-semibold opacity-75">· {m.name}</span>
                    </span>
                    <span
                      className={`text-sm font-black tabular-nums ${
                        isSelected ? "text-inherit" : "text-foreground"
                      }`}
                    >
                      {formatNumber(m.trips)} {m.trips === 1 ? "Trip" : "Trips"}
                    </span>
                  </div>
                  <div
                    className={`flex items-center justify-between text-[11px] mt-1 font-semibold tabular-nums ${
                      isSelected ? "opacity-85" : "text-muted-foreground"
                    }`}
                  >
                    <span>
                      {m.records} {m.records === 1 ? "delivery" : "deliveries"}
                    </span>
                    <span>{formatCurrency(m.cost)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* View Switcher: Deliveries List vs Vendor Ledger */}
      <div className="app-card p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab("deliveries")}
            className={`inline-flex items-center justify-center px-4 py-2 rounded text-xs font-black cursor-pointer ${
              activeTab === "deliveries"
                ? "bg-white text-primary border border-slate-300"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Pumice Deliveries ({pumicePurchases.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("vendors")}
            className={`inline-flex items-center justify-center px-4 py-2 rounded text-xs font-black cursor-pointer ${
              activeTab === "vendors"
                ? "bg-white text-primary border border-slate-300"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Vendor Ledger &amp; Directory ({vendorList.length})
          </button>
        </div>

        {vendorFilter !== "all" && (
          <button
            type="button"
            onClick={() => setVendorFilter("all")}
            className="inline-flex items-center px-2.5 py-1 rounded border border-primary/30 bg-primary/10 text-primary text-xs font-bold cursor-pointer"
          >
            Filtered Vendor: {vendorFilter} (Clear)
          </button>
        )}
      </div>

      {/* Vendor Ledger & Directory Tab */}
      {activeTab === "vendors" && (
        <div className="app-card overflow-hidden">
          <div className="p-3.5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50">
            <div>
              <h3 className="text-xs sm:text-sm font-black text-foreground">
                Pumice Vendor / Supplier Ledger &amp; Directory
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Save vendors/suppliers for instant auto-pull on purchase, view statements, or settle balances via bank transfer.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="flex-1 sm:w-64">
                <input
                  type="text"
                  placeholder="Search vendor, place, driver, plate..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="app-input h-9 text-xs"
                />
              </div>
              <Button variant="outline" onClick={handleOpenAddVendorModal} className="h-9 text-xs shrink-0">
                + Add Vendor
              </Button>
            </div>
          </div>

          {filteredVendors.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground space-y-2">
              <p>No pumice vendors recorded yet. Add a vendor/supplier or record a pumice purchase.</p>
              <Button variant="outline" onClick={handleOpenAddVendorModal}>
                + Add First Vendor / Supplier
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-slate-50 text-[11px] uppercase text-muted-foreground font-semibold">
                    <th className="px-2 py-2.5 text-left">Vendor / Owner</th>
                    <th className="px-2 py-2.5 text-left">Driver(s) &amp; Plate(s)</th>
                    <th className="px-2 py-2.5 text-left">Material Places</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Deliveries</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Total</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Paid</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Balance Due</th>
                    <th className="px-2 py-2.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredVendors.map((v) => {
                    const presetToUse: SavedPumiceVendor = v.savedPreset || {
                      id: `vendor-${v.vendor_name}`,
                      owner_name: v.vendor_name,
                      supplier_driver_name: v.drivers[0] || "",
                      truck_plate_number: v.plates[0] || "",
                      material_place: v.places[0] || "",
                      machine_id: defaultMachineId,
                    };
                    return (
                      <tr key={v.vendor_name} className="hover:bg-slate-50">
                        <td className="px-2 py-2.5 font-black text-foreground max-w-[140px] whitespace-normal break-words leading-snug">
                          <button
                            type="button"
                            onClick={() => {
                              setVendorFilter(v.vendor_name);
                              setActiveTab("deliveries");
                              setCurrentPage(1);
                            }}
                            className="text-left hover:text-primary hover:underline cursor-pointer"
                          >
                            {v.vendor_name}
                          </button>
                          <span className="ml-1 text-[10px] font-bold text-muted-foreground">
                            ({v.purchasesCount})
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-muted-foreground max-w-[150px] whitespace-normal break-words leading-snug">
                          <div>{v.drivers.length > 0 ? v.drivers.join(", ") : "—"}</div>
                          {v.plates.length > 0 && (
                            <div className="font-mono text-[10px] text-slate-700">{v.plates.join(", ")}</div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-muted-foreground max-w-[130px] whitespace-normal break-words leading-snug">
                          {v.places.length > 0 ? v.places.join(", ") : "—"}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-blue-700 tabular-nums whitespace-nowrap">
                          {formatVendorQty(v)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-foreground tabular-nums whitespace-nowrap">
                          {formatCurrency(v.totalAmount)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-emerald-600 tabular-nums whitespace-nowrap">
                          {formatCurrency(v.paidAmount)}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {v.balance > 0 ? (
                            <span className="inline-flex items-center rounded bg-rose-100 text-rose-700 px-2 py-0.5 text-[11px] font-black">
                              {formatCurrency(v.balance)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded bg-emerald-100 text-emerald-700 px-2 py-0.5 text-[10px] font-bold">
                              Paid
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenAdd(presetToUse)}
                              className="px-2 py-0.5 rounded bg-slate-900 hover:bg-black text-white text-[10px] font-bold cursor-pointer"
                            >
                              + Buy
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditVendorModal(v)}
                              className="px-2 py-0.5 rounded border border-border bg-white hover:bg-slate-100 text-foreground text-[10px] font-bold cursor-pointer"
                            >
                              Edit
                            </button>
                            {v.purchasesCount > 0 && (
                              <button
                                type="button"
                                onClick={() => setLedgerVendorName(v.vendor_name)}
                                className="px-2 py-0.5 rounded border border-border bg-white hover:bg-slate-100 text-foreground text-[10px] font-bold cursor-pointer"
                              >
                                Ledger
                              </button>
                            )}
                            {v.balance > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenPayVendor(v)}
                                className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Pay
                              </button>
                            )}
                            {v.purchasesCount === 0 && v.savedPreset && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSavedVendor(v.savedPreset!.id)}
                                className="px-2 py-0.5 rounded border border-rose-300 text-rose-700 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Deliveries Tab */}
      {activeTab === "deliveries" && (
        <>
          {/* Filter and Search Bar */}
          <div className="app-card p-3.5 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded w-fit text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentFilter("all");
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded cursor-pointer ${
                    paymentFilter === "all"
                      ? "bg-white text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  All Statuses ({pumicePurchases.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentFilter("Paid");
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded cursor-pointer ${
                    paymentFilter === "Paid"
                      ? "bg-white text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Paid
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentFilter("Partial");
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded cursor-pointer ${
                    paymentFilter === "Partial"
                      ? "bg-white text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Partial
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentFilter("Credit");
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded cursor-pointer ${
                    paymentFilter === "Credit"
                      ? "bg-white text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Credit
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full lg:w-auto">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Machine:</span>
                  <select
                    value={machineFilter}
                    onChange={(e) => {
                      setMachineFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="app-input h-9 text-xs w-full sm:w-36"
                  >
                    <option value="all">All Machines</option>
                    {machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} - {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Date:</span>
                  <select
                    value={dateSortOrder}
                    onChange={(e) => {
                      setDateSortOrder(e.target.value as DateSortOrder);
                      setCurrentPage(1);
                    }}
                    className="app-input h-9 text-xs w-full sm:w-36"
                  >
                    <option value="desc">Newest First</option>
                    <option value="asc">Oldest First</option>
                  </select>
                </div>

                <div className="w-full sm:w-64">
                  <input
                    type="text"
                    placeholder="Search owner, driver, place of material, plate..."
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="app-input h-9 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Filtered Trip Totals Strip (Overall + By Machine) */}
          <div className="app-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-black text-foreground tabular-nums">
                Total Trips: {formatNumber(filteredSummary.totalTrips)}{" "}
                {filteredSummary.totalTrips === 1 ? "Trip" : "Trips"}
              </span>
              <span className="text-muted-foreground">|</span>
              {filteredSummary.byMachine.map((m) => (
                <span key={m.id} className="font-bold text-foreground tabular-nums">
                  {m.code}: {formatNumber(m.trips)} {m.trips === 1 ? "Trip" : "Trips"}
                </span>
              ))}
            </div>
            <span className="font-black text-foreground tabular-nums">
              {formatCurrency(filteredSummary.totalCost)} ({filtered.length}{" "}
              {filtered.length === 1 ? "record" : "records"})
            </span>
          </div>

          {/* Bulk Selection Sticky Bar */}
          {selectedIds.length > 0 && (
            <div className="sticky top-2 z-20 rounded border border-slate-900 bg-slate-900 px-3.5 py-2.5 text-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-black">
                  {selectedIds.length} pumice {selectedIds.length === 1 ? "delivery" : "deliveries"} selected
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="rounded border border-white/30 px-2 py-0.5 text-[11px] font-bold hover:bg-white/10 cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setBulkDeleteOpen(true)}
                className="bg-rose-600 text-white hover:bg-rose-700"
              >
                Bulk Delete Selected ({selectedIds.length})
              </Button>
            </div>
          )}

          {/* Pumice Purchases List */}
          {filtered.length === 0 ? (
            <EmptyState
              title="No Pumice Purchases Recorded"
              description="Record pumice trip deliveries with machine selection, place of material, driver, and plate number details."
              action={
                <Button onClick={() => handleOpenAdd()}>
                  + Record Pumice Purchase
                </Button>
              }
            />
          ) : (
            <div className="app-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border bg-slate-50 text-[11px] uppercase text-muted-foreground font-semibold">
                      <th className="w-8 px-1.5 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisible}
                          aria-label="Select all pumice purchases on page"
                          className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                        />
                      </th>
                      <th className="w-px whitespace-nowrap px-2 py-2.5 text-left">Date</th>
                      <th className="w-px whitespace-nowrap px-1.5 py-2.5 text-left">Mach</th>
                      <th className="px-2 py-2.5 text-left">Place</th>
                      <th className="px-2 py-2.5 text-left">Owner Name</th>
                      <th className="px-2 py-2.5 text-left">Driver &amp; Plate</th>
                      <th className="px-2 py-2.5 text-right whitespace-nowrap">Qty</th>
                      <th className="px-2 py-2.5 text-right whitespace-nowrap">Unit Price</th>
                      <th className="px-2 py-2.5 text-right whitespace-nowrap font-bold text-foreground">Total Cost</th>
                      <th className="px-2 py-2.5 text-right whitespace-nowrap">Payment / Paid &amp; Due</th>
                      <th className="px-2 py-2.5 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {paginated.map((p) => {
                      const payInfo = getPurchasePaymentInfo(p);
                      const vName = getVendorName(p);
                      const mCode = getMachineCode(p.machine_id);
                      const isSelected = selectedSet.has(p.id);
                      return (
                        <tr key={p.id} className={isSelected ? "bg-amber-50/70" : "hover:bg-slate-50"}>
                          <td className="px-1.5 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOne(p.id)}
                              aria-label={`Select pumice delivery ${vName} ${p.date}`}
                              className="h-4 w-4 rounded border-slate-300 cursor-pointer"
                            />
                          </td>
                          <td
                            className="w-px whitespace-nowrap px-2 py-2 text-muted-foreground"
                            title={formatDateWithDay(p.date)}
                          >
                            <div className="font-medium text-foreground">
                              {formatShortDateWithDay(p.date)}
                            </div>
                            {formatTime(p.created_at) && (
                              <span className="block text-[10px] font-mono text-muted-foreground/80">
                                {formatTime(p.created_at)}
                              </span>
                            )}
                          </td>
                          <td className="w-px whitespace-nowrap px-1.5 py-2">
                            <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold bg-slate-100 border border-slate-300 text-slate-800">
                              {mCode}
                            </span>
                          </td>
                          <td className="px-2 py-2 font-semibold text-foreground max-w-[110px] whitespace-normal break-words leading-snug">
                            {p.material_place || "—"}
                          </td>
                          <td className="px-2 py-2 font-semibold text-foreground max-w-[115px] whitespace-normal break-words leading-snug">
                            <button
                              type="button"
                              onClick={() => setLedgerVendorName(vName)}
                              className="hover:text-primary hover:underline cursor-pointer text-left"
                            >
                              {p.owner_name || "—"}
                            </button>
                          </td>
                          <td className="px-2 py-2 max-w-[125px] whitespace-normal break-words leading-snug">
                            <div className="font-medium text-foreground">{p.supplier_driver_name}</div>
                            {p.truck_plate_number && (
                              <div className="font-mono text-[10px] font-bold text-slate-600 uppercase">
                                {p.truck_plate_number}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums font-bold">
                            {formatNumber(p.quantity_trucks)}{" "}
                            {Number(p.quantity_trucks) === 1 ? "Trip" : "Trips"}
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums text-muted-foreground">
                            <div>{formatCurrency(p.unit_price)}</div>
                            {priceChangeMap[p.id] && (
                              <span
                                title={`Previous trip price from ${vName} (${formatDateWithDay(
                                  priceChangeMap[p.id].previousDate
                                )}): ${formatCurrency(priceChangeMap[p.id].previousRawPrice)} / Trip`}
                                className={`inline-flex items-center gap-0.5 mt-0.5 rounded px-1 py-0.2 text-[10px] font-bold tabular-nums border ${
                                  priceChangeMap[p.id].direction === "up"
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                }`}
                              >
                                {priceChangeMap[p.id].direction === "up" ? "↑" : "↓"}{" "}
                                {priceChangeMap[p.id].direction === "up" ? "+" : "-"}
                                {formatCurrency(priceChangeMap[p.id].absDelta)} (
                                {priceChangeMap[p.id].pctChange > 0 ? "+" : ""}
                                {priceChangeMap[p.id].pctChange}%)
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums font-black text-foreground">
                            {formatCurrency(p.total_price)}
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                            <div className="flex items-center justify-end gap-1.5">
                              <Badge
                                tone={
                                  payInfo.status === "Paid"
                                    ? "success"
                                    : payInfo.status === "Partial"
                                    ? "warning"
                                    : "danger"
                                }
                              >
                                {payInfo.status}
                              </Badge>
                              <span className="font-bold text-emerald-600">
                                {formatCurrency(payInfo.paid)}
                              </span>
                            </div>
                            {payInfo.balance > 0 && (
                              <div className="font-bold text-rose-600 text-[11px] mt-0.5">
                                Due: {formatCurrency(payInfo.balance)}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenAddForVendor(p)}
                                title={`Add another purchase for ${vName}`}
                                className="px-1.5 py-0.5 rounded bg-slate-900 hover:bg-black text-white text-[10px] font-black cursor-pointer"
                              >
                                +
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(p)}
                                className="px-1.5 py-0.5 rounded border border-border text-[10px] font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setLedgerVendorName(vName)}
                                className="px-1.5 py-0.5 rounded border border-border text-[10px] font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                              >
                                Ledger
                              </button>
                              {payInfo.balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPayPurchase(p)}
                                  className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Pay
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteId(p.id)}
                                className="px-1.5 py-0.5 rounded border border-rose-300 text-[10px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                totalItems={filtered.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
              />
            </div>
          )}
        </>
      )}

      {/* Vendor Ledger & Printable Statement Modal */}
      {activeLedgerVendor &&
        activeLedgerVendor.summary &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="app-print-portal"
            className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60"
          >
            <div className="print-modal-content glass-popup w-full max-w-4xl my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400 space-y-4 bg-white text-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-300 print:hidden no-print">
                <div>
                  <h3 className="text-base font-black text-foreground">
                    Pumice Vendor Ledger &amp; Payment Statement
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {activeLedgerVendor.summary.vendor_name} ·{" "}
                    {formatVendorQty(activeLedgerVendor.summary)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded border border-slate-300 overflow-hidden text-xs font-bold mr-1">
                    <button
                      type="button"
                      onClick={() => setLedgerFilter("unpaid")}
                      className={`px-2.5 py-1 cursor-pointer ${
                        ledgerFilter === "unpaid"
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      Unpaid ({activeLedgerVendor.unpaidPurchases.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLedgerFilter("all")}
                      className={`px-2.5 py-1 cursor-pointer border-l border-slate-300 ${
                        ledgerFilter === "all"
                          ? "bg-slate-900 text-white"
                          : "bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      All ({activeLedgerVendor.purchases.length})
                    </button>
                  </div>
                  {activeLedgerVendor.summary.balance > 0 && (
                    <button
                      type="button"
                      onClick={() => handleOpenPayVendor(activeLedgerVendor.summary!)}
                      className="inline-flex items-center px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Pay Balance
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      copyReceiptText(buildVendorStatementText(activeLedgerVendor.summary!))
                    }
                    className="inline-flex items-center px-2.5 py-1 rounded border border-slate-300 bg-white text-foreground text-xs font-bold cursor-pointer hover:bg-slate-100"
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center px-2.5 py-1 rounded border border-slate-300 bg-white text-foreground text-xs font-bold cursor-pointer hover:bg-slate-100"
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerVendorName(null)}
                    className="px-2.5 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>

              {/* Printable Vendor Statement Sheet */}
              <div
                id="printable-document-sheet"
                className="printable-document p-5 sm:p-6 bg-white text-slate-900 rounded border-2 border-slate-900 space-y-4 print:m-0 print:p-4 print:border-2 print:border-slate-900 shadow-none"
              >
                <div className="border-b-2 border-slate-900 pb-3 space-y-3">
                  <div className="text-center space-y-1">
                    {companyName && (
                      <h2 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                        {companyName}
                      </h2>
                    )}
                    {(companyPhone || companyAddress) && (
                      <p className="text-sm sm:text-base text-slate-900 font-sans font-bold">
                        {[companyPhone ? `Tel / ስልክ: ${companyPhone}` : "", companyAddress]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                    {companyTin && (
                      <p className="text-sm sm:text-base text-slate-950 font-mono font-black">
                        TIN / የግ.ከ.መ.ቁ: {companyTin}
                      </p>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-slate-300">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 font-sans block">
                        PUMICE VENDOR STATEMENT / የፑሚስ አቅራቢ መግለጫ
                      </span>
                      <p className="text-base font-black text-slate-950 font-sans">
                        {activeLedgerVendor.summary.vendor_name}
                      </p>
                      {activeLedgerVendor.summary.places.length > 0 && (
                        <p className="text-xs sm:text-sm text-slate-900 font-semibold">
                          Places / ቦታዎች: {activeLedgerVendor.summary.places.join(", ")}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-slate-800 font-bold">
                        Date / ቀን: {formatGregorianDateWithDay(todayISO())}
                      </p>
                      <p className="text-xs text-slate-700 font-medium">
                        E.C.: {formatDateWithDay(todayISO())}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Summary Totals */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded border border-slate-400 bg-white">
                    <p className="text-[10px] font-bold text-slate-600">Total Deliveries</p>
                    <p className="text-xs font-black text-blue-700 tabular-nums mt-0.5">
                      {formatVendorQty(activeLedgerVendor.summary)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-slate-400 bg-white">
                    <p className="text-[10px] font-bold text-slate-600">Total Purchase</p>
                    <p className="text-xs font-black text-slate-950 tabular-nums mt-0.5">
                      {formatExactCurrency(activeLedgerVendor.summary.totalAmount)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-slate-400 bg-white">
                    <p className="text-[10px] font-bold text-slate-600">Total Paid</p>
                    <p className="text-xs font-black text-emerald-700 tabular-nums mt-0.5">
                      {formatExactCurrency(activeLedgerVendor.summary.paidAmount)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-slate-400 bg-white">
                    <p className="text-[10px] font-bold text-slate-600">Balance Due</p>
                    <p className="text-xs font-black text-rose-700 tabular-nums mt-0.5">
                      {formatExactCurrency(activeLedgerVendor.summary.balance)}
                    </p>
                  </div>
                </div>

                {/* 1. Pumice Deliveries Table (Printable lists Unpaid only) */}
                <div>
                  <h4 className="text-xs font-black text-foreground mb-2">
                    {ledgerFilter === "unpaid" ? (
                      <>1. Unpaid Pumice Trip Deliveries ({activeLedgerVendor.unpaidPurchases.length})</>
                    ) : (
                      <>
                        <span className="print:hidden">
                          1. Pumice Trip Deliveries ({activeLedgerVendor.purchases.length})
                        </span>
                        <span className="hidden print:inline">
                          1. Unpaid Pumice Trip Deliveries ({activeLedgerVendor.unpaidPurchases.length})
                        </span>
                      </>
                    )}
                  </h4>
                  {(ledgerFilter === "unpaid"
                    ? activeLedgerVendor.unpaidPurchases
                    : activeLedgerVendor.purchases
                  ).length === 0 ? (
                    <p className="text-xs text-muted-foreground italic p-3 border border-border rounded">
                      All deliveries are paid in full (0 unpaid records).
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-900 rounded">
                      <table className="w-full text-xs">
                        <thead className="bg-white font-bold border-b-2 border-slate-900 text-slate-950">
                          <tr>
                            <th className="p-2 text-left">Date</th>
                            <th className="p-2 text-left">Machine</th>
                            <th className="p-2 text-left">Place of Material</th>
                            <th className="p-2 text-left">Driver</th>
                            <th className="p-2 text-left">Plate #</th>
                            <th className="p-2 text-right">Trips</th>
                            <th className="p-2 text-right">Total</th>
                            <th className="p-2 text-right">Paid</th>
                            <th className="p-2 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {(ledgerFilter === "unpaid"
                            ? activeLedgerVendor.unpaidPurchases
                            : activeLedgerVendor.purchases
                          ).map((p) => {
                            const info = getPurchasePaymentInfo(p);
                            return (
                              <tr key={p.id} className={info.balance <= 0 ? "print:hidden" : ""}>
                                <td className="p-2 whitespace-nowrap">
                                  <span className="font-semibold text-slate-900">
                                    {formatGregorianDateWithDay(p.date)}
                                    {formatTime(p.created_at) ? ` · ${formatTime(p.created_at)}` : ""}
                                  </span>
                                  <span className="block text-[10px] text-slate-500 font-normal">
                                    EC: {formatDateWithDay(p.date)}
                                  </span>
                                </td>
                                <td className="p-2 font-bold">{getMachineCode(p.machine_id)}</td>
                                <td className="p-2 font-semibold">{p.material_place || "—"}</td>
                                <td className="p-2">{p.supplier_driver_name}</td>
                                <td className="p-2 font-mono uppercase">{p.truck_plate_number || "—"}</td>
                                <td className="p-2 text-right tabular-nums">
                                  {formatNumber(p.quantity_trucks)}{" "}
                                  {Number(p.quantity_trucks) === 1 ? "Trip" : "Trips"}
                                </td>
                                <td className="p-2 text-right font-bold tabular-nums">
                                  {formatExactCurrency(p.total_price)}
                                </td>
                                <td className="p-2 text-right text-emerald-600 font-bold tabular-nums">
                                  {formatExactCurrency(info.paid)}
                                </td>
                                <td className="p-2 text-right text-rose-600 font-bold tabular-nums">
                                  {formatExactCurrency(info.balance)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        {activeLedgerVendor.unpaidPurchases.length > 0 && (
                          <tfoot className="bg-white border-t-2 border-slate-900 font-bold">
                            <tr>
                              <td colSpan={8} className="p-2 text-right">
                                Total Unpaid Balance:
                              </td>
                              <td className="p-2 text-right text-rose-600 font-black tabular-nums">
                                {formatExactCurrency(
                                  activeLedgerVendor.unpaidPurchases.reduce(
                                    (sum, p) => sum + getPurchasePaymentInfo(p).balance,
                                    0
                                  )
                                )}
                              </td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  )}
                </div>

                {/* 2. Payment History Table (Hidden in Unpaid/Print view) */}
                {ledgerFilter === "all" && (
                  <div className="no-print print:hidden">
                    <h4 className="text-xs font-black text-foreground mb-2">
                      2. Payment History &amp; Installment Receipts ({activeLedgerVendor.groupedPayments.length})
                    </h4>
                    {activeLedgerVendor.groupedPayments.length === 0 ? (
                      <p className="text-xs text-muted-foreground p-3 border border-border rounded">
                        No payment receipts logged yet for this vendor.
                      </p>
                    ) : (
                      <div className="overflow-x-auto border border-border rounded">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-100 font-bold border-b border-border">
                            <tr>
                              <th className="p-2 text-left">Date</th>
                              <th className="p-2 text-left">Method</th>
                              <th className="p-2 text-left">Reference / Plate #</th>
                              <th className="p-2 text-left">Notes</th>
                              <th className="p-2 text-right">Amount Paid</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {activeLedgerVendor.groupedPayments.map((grp) => (
                              <tr key={grp.groupId}>
                                <td className="p-2 whitespace-nowrap">
                                  {formatDateWithDay(grp.date)}
                                  {formatTime(grp.createdAt) && (
                                    <span className="block text-[10px] font-mono text-slate-500">
                                      {formatTime(grp.createdAt)}
                                    </span>
                                  )}
                                </td>
                                <td className="p-2 font-bold">{grp.method}</td>
                                <td className="p-2 font-mono uppercase">{grp.reference || "—"}</td>
                                <td className="p-2 text-muted-foreground">
                                  {grp.isBulk
                                    ? `Combined payment (${grp.purchaseIds.length || grp.payments.length} deliveries)${grp.notes ? ` · ${grp.notes}` : ""}`
                                    : grp.notes || "—"}
                                </td>
                                <td className="p-2 text-right font-black text-emerald-600 tabular-nums">
                                  {formatCurrency(grp.totalAmount)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Printable Signature Footer */}
                <div className="pt-6 border-t-2 border-slate-900 space-y-3 text-[10px] text-slate-600 font-sans">
                  <div className="flex justify-between">
                    <div>
                      <p className="font-bold text-slate-800 uppercase">Authorized Signature ({companyName})</p>
                      <div className="h-8 border-b border-dashed border-slate-400 w-40 mt-1" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-800">Vendor Acknowledgment</p>
                      <div className="h-8 border-b border-dashed border-slate-400 w-40 mt-1" />
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-300 flex justify-between items-center text-[10px]">
                    <span className="font-bold uppercase text-slate-800">{companyName}</span>
                    <span>Tel: {companyPhone}{companyAddress ? ` · ${companyAddress}` : ""}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Record Pumice Purchase Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-2xl my-auto max-h-[92vh] flex flex-col bg-white rounded border border-slate-400 text-foreground overflow-hidden">
            <div className="flex items-center justify-between gap-2 p-4 border-b border-border bg-slate-50">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-black">
                  {editingPurchaseId ? "Edit Pumice Purchase (Trip)" : "Record Pumice Purchase (Trip)"}
                </h3>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClearModalFields}
                  className="px-2.5 py-1 rounded border border-border text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Clear Fields
                </button>
                <button
                  type="button"
                  onClick={closePumiceModal}
                  className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="p-4 overflow-y-auto space-y-3.5 text-xs">
              {formError && (
                <div className="p-2.5 rounded bg-red-100 border border-red-300 text-red-900 font-bold">
                  {formError}
                </div>
              )}

              {/* Quick Pick Saved Vendor / Auto-Pull */}
              {autoPullPresets.length > 0 && (
                <div className="p-2.5 rounded border border-slate-300 bg-slate-50 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold uppercase text-slate-700">
                      Quick Pick Vendor / Supplier (Auto-Pull)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        closePumiceModal();
                        handleOpenAddVendorModal();
                      }}
                      className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                    >
                      + New Vendor
                    </button>
                  </div>
                  <select
                    value={selectedPresetKey}
                    onChange={(e) => handlePullVendorPreset(e.target.value)}
                    className="app-input font-bold"
                  >
                    <option value="">-- Pull saved vendor / driver details --</option>
                    {autoPullPresets.map((preset) => {
                      const mainName = getSavedVendorDisplayName(preset);
                      const details = [
                        preset.supplier_driver_name && preset.supplier_driver_name !== mainName
                          ? preset.supplier_driver_name
                          : null,
                        preset.truck_plate_number || null,
                        preset.material_place || null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <option key={preset.id} value={preset.id}>
                          {mainName}
                          {details ? ` - ${details}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <EthiopianDateInput
                    label="Purchase Date"
                    required
                    compact
                    value={formData.date}
                    onChange={(d) => setFormData({ ...formData, date: d })}
                  />
                </div>
                <div>
                  <label className="app-label">Owner / Vendor Name (Optional)</label>
                  <AutocompleteInput<SavedPumiceVendor>
                    placeholder="Type 1-2 letters (e.g. Tesfaye)..."
                    value={formData.owner_name}
                    items={autoPullPresets}
                    getPrimaryLabel={(p) => getSavedVendorDisplayName(p)}
                    getSearchText={(p) =>
                      `${p.owner_name} ${p.supplier_driver_name} ${p.truck_plate_number} ${p.material_place}`
                    }
                    getMetaChips={(p) => [
                      { label: "Driver", value: p.supplier_driver_name },
                      { label: "Plate", value: p.truck_plate_number },
                      { label: "Place", value: p.material_place },
                      {
                        label: "Price",
                        value: p.default_unit_price ? formatCurrency(p.default_unit_price) : "",
                      },
                    ]}
                    onChange={(val) => setFormData({ ...formData, owner_name: val })}
                    onSelect={(p) => handlePullVendorPreset(p.id)}
                    className="app-input font-bold"
                  />
                </div>
              </div>

              <datalist id="pumice-places-list">
                {existingPlaces.map((pl) => (
                  <option key={pl} value={pl} />
                ))}
              </datalist>

              {/* Delivery Entries (Supports adding 2+ trucks in one batch under this vendor) */}
              <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 border border-border/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="app-label mb-0">
                      Truck / Trip Deliveries ({formData.entries.length}) *
                    </label>
                    <span className="text-[10px] text-muted-foreground">
                      Same vendor brings multiple trucks? Click + to add another trip purchase.
                    </span>
                  </div>
                  {!editingPurchaseId && (
                    <button
                      type="button"
                      onClick={handleAddVendorPurchaseEntry}
                      className="px-2.5 py-1 rounded bg-slate-900 hover:bg-black text-white text-[11px] font-bold transition cursor-pointer"
                    >
                      + Add Another Truck / Trip
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {formData.entries.map((entry, idx) => {
                    const qtyNum = Number(entry.quantity_trucks) || 0;
                    const priceNum = Number(entry.unit_price) || 0;
                    const lineTotal = qtyNum * priceNum;
                    return (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-white border border-border space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                            Delivery Entry #{idx + 1}
                          </span>
                          {formData.entries.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemovePurchaseEntry(idx)}
                              title="Remove this delivery entry"
                              className="px-2 py-0.5 rounded border border-red-300 text-red-600 hover:bg-red-50 text-[11px] font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="app-label">Machine *</label>
                            <select
                              required
                              value={entry.machine_id}
                              onChange={(e) =>
                                handleUpdatePurchaseEntry(idx, { machine_id: e.target.value })
                              }
                              className="app-input font-bold"
                            >
                              <option value="">-- Select Machine --</option>
                              {machines.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.code} - {m.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="app-label">Place of the Material *</label>
                            <input
                              type="text"
                              required
                              list="pumice-places-list"
                              placeholder="e.g. Nazret Quarry, Mojo, Koka"
                              value={entry.material_place}
                              onChange={(e) =>
                                handleUpdatePurchaseEntry(idx, { material_place: e.target.value })
                              }
                              className="app-input font-bold"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="app-label">Supplier / Driver Name *</label>
                            <AutocompleteInput<SavedPumiceVendor>
                              required
                              placeholder="Type 1-2 letters (e.g. Kebede)..."
                              value={entry.supplier_driver_name}
                              items={autoPullPresets}
                              getPrimaryLabel={(p) =>
                                p.supplier_driver_name || getSavedVendorDisplayName(p)
                              }
                              getSearchText={(p) =>
                                `${p.supplier_driver_name} ${p.owner_name} ${p.truck_plate_number} ${p.material_place}`
                              }
                              getMetaChips={(p) => [
                                { label: "Owner", value: p.owner_name },
                                { label: "Plate", value: p.truck_plate_number },
                                { label: "Place", value: p.material_place },
                                {
                                  label: "Price",
                                  value: p.default_unit_price
                                    ? formatCurrency(p.default_unit_price)
                                    : "",
                                },
                              ]}
                              onChange={(val) =>
                                handleUpdatePurchaseEntry(idx, { supplier_driver_name: val })
                              }
                              onSelect={(p) => handleSelectEntryPreset(idx, p)}
                              className="app-input font-bold"
                            />
                          </div>

                          <div>
                            <label className="app-label">Truck Plate Number *</label>
                            <AutocompleteInput<SavedPumiceVendor>
                              required
                              placeholder="Type plate (e.g. AA 3-84729)..."
                              value={entry.truck_plate_number}
                              items={autoPullPresets}
                              getPrimaryLabel={(p) =>
                                p.truck_plate_number || getSavedVendorDisplayName(p)
                              }
                              getSearchText={(p) =>
                                `${p.truck_plate_number} ${p.owner_name} ${p.supplier_driver_name} ${p.material_place}`
                              }
                              getMetaChips={(p) => [
                                { label: "Owner", value: p.owner_name },
                                { label: "Driver", value: p.supplier_driver_name },
                                { label: "Place", value: p.material_place },
                                {
                                  label: "Price",
                                  value: p.default_unit_price
                                    ? formatCurrency(p.default_unit_price)
                                    : "",
                                },
                              ]}
                              onChange={(val) =>
                                handleUpdatePurchaseEntry(idx, {
                                  truck_plate_number: val.toUpperCase(),
                                })
                              }
                              onSelect={(p) => handleSelectEntryPreset(idx, p)}
                              className="app-input font-mono uppercase font-bold"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="app-label">Trips (Unit: Trip) *</label>
                            <input
                              type="number"
                              step="any"
                              min="0.5"
                              required
                              value={entry.quantity_trucks}
                              onChange={(e) =>
                                handleUpdatePurchaseEntry(idx, {
                                  quantity_trucks:
                                    e.target.value === "" ? "" : Number(e.target.value),
                                })
                              }
                              className="app-input font-mono font-bold"
                            />
                          </div>

                          <div>
                            <label className="app-label">Price per Trip (ETB) *</label>
                            <input
                              type="number"
                              step="any"
                              min="1"
                              required
                              placeholder="e.g. 15000"
                              value={entry.unit_price}
                              onChange={(e) =>
                                handleUpdatePurchaseEntry(idx, {
                                  unit_price:
                                    e.target.value === "" ? "" : Number(e.target.value),
                                })
                              }
                              className="app-input font-mono font-bold"
                            />
                          </div>
                        </div>

                        {(() => {
                          const entryLiveComparison = getPumicePurchaseLivePriceComparison(
                            {
                              editingId: editingPurchaseId,
                              owner_name: formData.owner_name,
                              supplier_driver_name: entry.supplier_driver_name,
                              unit_price: entry.unit_price,
                              date: formData.date,
                            },
                            pumicePurchases
                          );
                          if (!entryLiveComparison) return null;
                          return (
                            <div
                              className={`px-2.5 py-1.5 rounded border text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2 ${
                                entryLiveComparison.direction === "up"
                                  ? "bg-rose-50 border-rose-200 text-rose-800"
                                  : "bg-emerald-50 border-emerald-200 text-emerald-800"
                              }`}
                            >
                              <span>
                                {entryLiveComparison.direction === "up" ? "↑ Trip Price Increase:" : "↓ Trip Price Drop:"}{" "}
                                <strong>
                                  {entryLiveComparison.direction === "up" ? "+" : "-"}
                                  {formatCurrency(entryLiveComparison.absDelta)}/Trip (
                                  {entryLiveComparison.pctChange > 0 ? "+" : ""}
                                  {entryLiveComparison.pctChange}%)
                                </strong>
                              </span>
                              <span className="text-[10px] opacity-85">
                                Last: {formatCurrency(entryLiveComparison.previousRawPrice)}/Trip (
                                {formatDateWithDay(entryLiveComparison.previousDate)})
                              </span>
                            </div>
                          );
                        })()}

                        {lineTotal > 0 && (
                          <div className="text-right text-[10px] text-muted-foreground font-mono pt-1 border-t border-border/50">
                            Line Subtotal ({qtyNum} {qtyNum === 1 ? "Trip" : "Trips"}):{" "}
                            <strong className="text-foreground">{formatCurrency(lineTotal)}</strong>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded bg-slate-900 text-white font-bold flex items-center justify-between">
                <div>
                  <span>Total Purchase Cost:</span>
                  <span className="block text-[10px] font-normal opacity-80 mt-0.5">
                    {formData.entries.length} {formData.entries.length === 1 ? "delivery" : "deliveries"} ·{" "}
                    {formatNumber(liveTotalTrips)} {liveTotalTrips === 1 ? "Trip" : "Trips"}
                  </span>
                </div>
                <span className="text-base font-mono font-black">{formatCurrency(liveTotalPrice)}</span>
              </div>

              <div>
                <label className="app-label">Payment Status *</label>
                <select
                  required
                  value={formData.payment_status}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      payment_status: e.target.value as "Paid" | "Partial" | "Credit" | "",
                    })
                  }
                  className="app-input font-bold"
                >
                  <option value="">-- Select Payment Status --</option>
                  <option value="Paid">Paid in Full</option>
                  <option value="Partial">Partial Payment</option>
                  <option value="Credit">Credit / Unpaid</option>
                </select>
              </div>

              {formData.payment_status === "Partial" && (
                <div className="grid grid-cols-2 gap-3 p-3 rounded border border-amber-300 bg-amber-50">
                  <div>
                    <label className="app-label">Amount Paid Today (ETB) *</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max={liveTotalPrice || undefined}
                      required
                      value={formData.paid_amount}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          paid_amount: e.target.value === "" ? "" : Number(e.target.value),
                        })
                      }
                      className="app-input font-mono font-bold"
                    />
                  </div>
                  <div className="flex flex-col justify-center">
                    <span className="text-[10px] uppercase font-bold text-amber-800">
                      Remaining Credit
                    </span>
                    <span className="text-sm font-black text-rose-600 tabular-nums mt-0.5">
                      {formatCurrency(liveRemainingCredit)}
                    </span>
                  </div>
                </div>
              )}

              {formData.payment_status !== "Credit" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="app-label">Payment Method *</label>
                    <PaymentMethodSelect
                      required
                      value={formData.payment_method}
                      paymentAmount={!editingPurchaseId ? livePaidAmount : undefined}
                      onChange={(method) => setFormData({ ...formData, payment_method: method })}
                      className="app-input font-bold"
                    />
                  </div>
                  <div>
                    <label className="app-label">Reference / Bank Slip # (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. TRF-1042 or Receipt #"
                      value={formData.reference_no}
                      onChange={(e) => setFormData({ ...formData, reference_no: e.target.value })}
                      className="app-input font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
                <Button
                  variant="outline"
                  type="button"
                  onClick={closePumiceModal}
                >
                  Cancel
                </Button>
                <Button type="submit" className="bg-slate-900 text-white font-bold">
                  {editingPurchaseId
                    ? "Save Changes"
                    : formData.entries.length > 1
                    ? `Save ${formData.entries.length} Pumice Purchases`
                    : "Save Pumice Purchase"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Pumice Vendor / Supplier Modal */}
      {vendorModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-md my-auto max-h-[90vh] flex flex-col bg-white rounded border border-slate-400 text-foreground overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-border bg-slate-50">
              <h3 className="text-base font-black">
                {editingVendorTarget ? "Edit Pumice Vendor / Supplier" : "Add Pumice Vendor / Supplier"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setVendorModalOpen(false);
                  setEditingVendorTarget(null);
                }}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveVendorOnly} className="p-4 overflow-y-auto space-y-3.5 text-xs">
              {vendorFormError && (
                <div className="p-2.5 rounded bg-red-100 border border-red-300 text-red-900 font-bold">
                  {vendorFormError}
                </div>
              )}

              <div>
                <label className="app-label">Owner / Vendor Name</label>
                <input
                  type="text"
                  placeholder="e.g. Ato Tesfaye"
                  value={vendorFormData.owner_name}
                  onChange={(e) => setVendorFormData({ ...vendorFormData, owner_name: e.target.value })}
                  className="app-input font-bold"
                />
              </div>

              <div>
                <label className="app-label">Supplier / Driver Name</label>
                <input
                  type="text"
                  placeholder="e.g. Kebede M."
                  value={vendorFormData.supplier_driver_name}
                  onChange={(e) => setVendorFormData({ ...vendorFormData, supplier_driver_name: e.target.value })}
                  className="app-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Truck Plate Number</label>
                  <input
                    type="text"
                    placeholder="e.g. AA 3-84729"
                    value={vendorFormData.truck_plate_number}
                    onChange={(e) => setVendorFormData({ ...vendorFormData, truck_plate_number: e.target.value })}
                    className="app-input font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="app-label">Default Machine</label>
                  <select
                    value={vendorFormData.machine_id}
                    onChange={(e) => setVendorFormData({ ...vendorFormData, machine_id: e.target.value })}
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Machine --</option>
                    {machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.code} - {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="app-label">Place of the Material</label>
                <input
                  type="text"
                  list="pumice-places-list"
                  placeholder="e.g. Nazret Quarry, Mojo, Koka"
                  value={vendorFormData.material_place}
                  onChange={(e) => setVendorFormData({ ...vendorFormData, material_place: e.target.value })}
                  className="app-input"
                />
              </div>

              <div>
                <label className="app-label">Default Price per Trip (ETB, Optional)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="e.g. 15000"
                  value={vendorFormData.default_unit_price}
                  onChange={(e) =>
                    setVendorFormData({ ...vendorFormData, default_unit_price: e.target.value as unknown as number })
                  }
                  className="app-input font-mono font-bold"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => {
                    setVendorModalOpen(false);
                    setEditingVendorTarget(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" className="bg-slate-900 text-white font-bold">
                  {editingVendorTarget ? "Save Vendor Changes" : "Save Vendor / Supplier"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Vendor / Purchase Balance Modal (Bank Transfer Only) */}
      {(payingPurchase || payingVendor) && (
        <div className="fixed inset-0 z-[10000] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 border border-slate-400 bg-white">
            <div className="flex items-center justify-between pb-3 border-b border-slate-300">
              <div>
                <h3 className="text-base font-black text-foreground">Pay Pumice Vendor Balance</h3>
                <p className="text-xs text-muted-foreground">
                  {payingPurchase
                    ? `${getVendorName(payingPurchase)} • ${payingPurchase.material_place || payingPurchase.truck_plate_number}`
                    : `${payingVendor?.vendor_name} (${formatVendorQty(payingVendor!)})`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayingPurchase(null);
                  setPayingVendor(null);
                }}
                className="px-2 py-1 rounded border border-slate-300 text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handlePaySubmit} className="mt-4 space-y-3.5 text-xs">
              <div className="p-3 rounded border border-rose-300 bg-rose-50 flex items-center justify-between">
                <span className="font-bold text-muted-foreground">Remaining Balance Due:</span>
                <span className="text-base font-black text-rose-600 tabular-nums">
                  {formatCurrency(
                    payingPurchase
                      ? getPurchasePaymentInfo(payingPurchase).balance
                      : payingVendor?.balance || 0
                  )}
                </span>
              </div>

              <div>
                <label className="app-label">Payment Amount (ETB) *</label>
                <input
                  type="number"
                  min="1"
                  max={
                    payingPurchase
                      ? getPurchasePaymentInfo(payingPurchase).balance
                      : payingVendor?.balance || undefined
                  }
                  step="any"
                  required
                  placeholder="Enter amount to pay"
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value as unknown as number)}
                  className="app-input font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Payment Method *</label>
                  <PaymentMethodSelect
                    required
                    value={payMethodInput}
                    paymentAmount={Number(payAmountInput) || 0}
                    onChange={(method) => setPayMethodInput(method)}
                    className="app-input font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Reference / Bank Slip # (Optional)</label>
                  <input
                    type="text"
                    placeholder="TRF-... or Plate #"
                    value={payRefInput}
                    onChange={(e) => setPayRefInput(e.target.value)}
                    className="app-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPayingPurchase(null);
                    setPayingVendor(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit">Save Vendor Payment</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Pumice Purchase Record?"
        description="Are you sure you want to delete this pumice purchase record? This action cannot be undone."
        confirmLabel="Delete Purchase"
        onConfirm={() => {
          if (deleteId) {
            deletePumicePurchase(deleteId);
            setDeleteId(null);
          }
        }}
      />

      {/* Bulk Delete Confirmation */}
      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => !open && setBulkDeleteOpen(false)}
        title={`Delete ${selectedIds.length} Selected Pumice Purchases?`}
        description="Deleting selected pumice deliveries will also reverse linked supplier payment records. This action cannot be undone."
        confirmLabel={`Delete ${selectedIds.length} Records`}
        onConfirm={() => {
          if (selectedIds.length > 0) {
            const ok = deletePumicePurchasesBulk(selectedIds);
            if (ok) {
              setSelectedIds([]);
              setBulkDeleteOpen(false);
            }
          }
        }}
      />
    </div>
  );
}
