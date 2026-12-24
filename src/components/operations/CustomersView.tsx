import React, { useState, useMemo, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useData } from "../../context/DataContext";
import type { Customer, SaleRecord, OfficialLetter, LetterFontSize } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { Badge } from "../common/Badge";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";
import { Pagination } from "../common/Pagination";
import {
  formatCurrency,
  formatExactCurrency,
  formatNumber,
  formatDate,
  formatGregorianDate,
  todayISO,
  copyReceiptText,
  normalizeEntityKey,
  normalizeEntityName,
  getNextCustomerInvoiceNumber,
  useAmountsHidden,
} from "../../lib/format";
import { getCompanyPrintDetails } from "../../lib/constants";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { summarizeBlockTypesSold } from "../../lib/ledgerSummary";
import { sortPaymentsAsc } from "../../lib/receiptOrder";
import { groupCustomerPayments } from "../../lib/customerPaymentGrouping";
import { sortByDateOrder } from "../../lib/dateSort";
import {
  DeliveryInvoiceModal,
  createBlankDirectSaleTemplate,
  type DeliveryInvoiceData,
} from "./DeliveryInvoiceModal";
import { OfficialLetterModal } from "./OfficialLetterModal";
import { QuickPaymentModal } from "./QuickPaymentModal";
import { getNextLetterRefNo } from "../../lib/letterUtils";
import { notifySuccess } from "../../lib/notify";

type CustomerFilterTab = "all" | "debtors" | "active_orders";
type CustomerSortBy = "balance_desc" | "orders_desc" | "purchases_desc" | "name_asc";
type LedgerModalTab = "unpaid" | "statement" | "invoices" | "payments" | "orders";

interface StatementEntry {
  id: string;
  date: string;
  createdAt: string;
  type: "INVOICE" | "PAYMENT";
  reference: string;
  description: string;
  methodOrStatus: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export function CustomersView() {
  const amountsHidden = useAmountsHidden();
  const navigate = useNavigate();
  const {
    company,
    customers,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    getCustomerStats,
    sales,
    payments,
    orders,
    hcbTypes,
    getSalePaymentSummary,
    officialLetters = [],
    setOfficialLetters,
  } = useData();

  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);

  const initialCustomerDraft = useMemo(() => loadDraft<any>("customer_form"), []);
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialCustomerDraft?.isOpen));
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(
    () => initialCustomerDraft?.data?.editingCustomer ?? null
  );
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialCustomerDraft?.isOpen));
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [ledgerCust, setLedgerCust] = useState<Customer | null>(null);
  const [ledgerTab, setLedgerTab] = useState<LedgerModalTab>("unpaid");
  const [blankInvoice, setBlankInvoice] = useState<DeliveryInvoiceData | null>(null);
  const [agingLetterPreview, setAgingLetterPreview] = useState<OfficialLetter | null>(null);

  const handleGenerateAgingLetter = (customer: Customer, balance: number, agingDays: number) => {
    const refNo = getNextLetterRefNo(officialLetters, "am", todayISO());
    const formattedBal = formatExactCurrency(balance);
    const agingPhrase = agingDays > 0 ? `ከ${agingDays} ቀናት በፊት ጀምሮ ያለ` : "ያልተከፈለ";

    const bodyAm = `ድርጅታችን ከዚህ ቀደም ባቀረበልዎ የኮንክሪት ብሎኬት (HCB) ሽያጭ መሠረት፣ በሂሳብ መዝገባችን ላይ የደረሰውን ያልተከፈለ ቀሪ ሂሳብ ስናጣራ በአጠቃላይ ${formattedBal} (${agingPhrase}) ቀሪ እዳ እንዳለብዎት ያሳያል።

ይህ ያልተከፈለ ሂሳብ የክፍያ ጊዜው ካለፈ በርካታ ቀናት ያስቆጠረ በመሆኑ፣ የፋይናንስ ኦዲትና የጥሬ ገንዘብ ፍሰት ስራችንን እያስተጓጎለ ይገኛል።

ስለሆነም ይህ ማሳሰቢያ ደብዳቤ ከደረሰዎት ቀን ጀምሮ ባሉት 3 (ሶስት) የስራ ቀናት ውስጥ የተጠቀሰውን ቀሪ ሂሳብ በድርጅታችን የባንክ ሂሳብ ወይም በዋናው ገንዘብ ያዥ በኩል ገቢ በማድረግ የክፍያ ደረሰኝ ቅጂ እንድታቀርቡልን በትህትና እናሳስባለን። የሂሳብ ማጣራት ወይም ማስተካከያ የሚያስፈልግዎት ከሆነ ከፋይናንስ ክፍላችን ጋር በአካል ወይም በስልክ በመገናኘት ማረጋገጥ እንደሚችሉ እንገልጻለን።

ለተባባሪነታችሁ በቅድሚያ እናመሰግናለን።`;

    const newLetter: OfficialLetter = {
      id: `ltr_aging_${customer.id}_${Date.now()}`,
      ref_no: refNo,
      date: todayISO(),
      language: "am",
      font_size: 14,
      recipient_name: customer.name,
      recipient_address: customer.address?.trim() || "Addis Ababa",
      subject: `ጉዳዩ፡- ጊዜው ያለፈበትን ያልተከፈለ ቀሪ ${formattedBal} ሂሳብ ስለመጠየቅ (Aging Balance Demand Notice)`,
      salutation: `ለ${customer.name}፤`,
      body: bodyAm,
      closing: `ከሰላምታ ጋር\nየፋይናንስና ሂሳብ አስተዳደር ክፍል`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setOfficialLetters((prev) => [newLetter, ...prev]);
    setAgingLetterPreview(newLetter);
    notifySuccess(`Aging demand letter ${refNo} generated for ${customer.name}.`);
  };

  const handleUpdateLetterFontSize = (letterId: string, fontSize: LetterFontSize) => {
    setOfficialLetters((prev) =>
      prev.map((l) => (l.id === letterId ? { ...l, font_size: fontSize } : l))
    );
    if (agingLetterPreview && agingLetterPreview.id === letterId) {
      setAgingLetterPreview({ ...agingLetterPreview, font_size: fontSize });
    }
  };

  // Manage print isolation so the rest of the web app is completely hidden during customer statement print
  useEffect(() => {
    if (ledgerCust) {
      document.body.classList.add("modal-print-active");
    } else if (!blankInvoice) {
      document.body.classList.remove("modal-print-active");
    }
    return () => {
      if (!blankInvoice) {
        document.body.classList.remove("modal-print-active");
      }
    };
  }, [ledgerCust, blankInvoice]);
  const [quickPayOpen, setQuickPayOpen] = useState(false);
  const [paymentCust, setPaymentCust] = useState<Customer | null>(null);
  const [paymentSaleTarget, setPaymentSaleTarget] = useState<SaleRecord | null>(null);

  const [search, setSearch] = useState("");
  const [filterTab, setFilterTab] = useState<CustomerFilterTab>("all");
  const [sortBy, setSortBy] = useState<CustomerSortBy>("balance_desc");
  const [viewMode, setViewMode] = useState<"cards" | "table">("table");

  const [formData, setFormData] = useState(() =>
    initialCustomerDraft?.data?.formData || {
      name: "",
      phone: "",
      tin: "",
      truck_plate: "",
      driver_name: "",
      address: "",
      invoice_prefix: "",
    }
  );

  useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("customer_form");
        if (d?.isOpen && d.data?.formData) {
          setEditingCustomer(d.data.editingCustomer ?? null);
          setFormData(d.data.formData);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
  }, [modalOpen]);

  useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "customer_form",
      { editingCustomer, formData },
      {
        isOpen: true,
        summary: formData.name?.trim() || "Draft",
      }
    );
  }, [modalOpen, editingCustomer, formData]);

  const closeCustomerModal = () => {
    setModalOpen(false);
    setEditingCustomer(null);
    setDraftRecovered(false);
    clearDraft("customer_form");
  };

  const allSaleInvoiceNos = useMemo(
    () => [
      ...sales.map((s) => s.invoice_no),
      ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
    ],
    [sales, orders]
  );

  // Compute rich customer ledger metrics (optimized with O(N) Maps for smooth performance on lower-spec computers)
  const enrichedCustomers = useMemo(() => {
    const todayMs = new Date().getTime();

    // 1. Build fast lookup maps for sales and orders
    const salesByCustId = new Map<string, SaleRecord[]>();
    const salesByCustName = new Map<string, SaleRecord[]>();
    for (let i = 0; i < sales.length; i++) {
      const s = sales[i];
      if (s.customer_id) {
        const l = salesByCustId.get(s.customer_id);
        if (l) l.push(s);
        else salesByCustId.set(s.customer_id, [s]);
      }
      if (s.customer_name) {
        const k = normalizeEntityKey(s.customer_name);
        const l = salesByCustName.get(k);
        if (l) l.push(s);
        else salesByCustName.set(k, [s]);
      }
    }

    const ordersByCustId = new Map<string, typeof orders>();
    const ordersByCustPhone = new Map<string, typeof orders>();
    const ordersByCustName = new Map<string, typeof orders>();
    for (let i = 0; i < orders.length; i++) {
      const o = orders[i];
      if (o.customer_id) {
        const l = ordersByCustId.get(o.customer_id);
        if (l) l.push(o);
        else ordersByCustId.set(o.customer_id, [o]);
      }
      if (o.customer_phone) {
        const l = ordersByCustPhone.get(o.customer_phone);
        if (l) l.push(o);
        else ordersByCustPhone.set(o.customer_phone, [o]);
      }
      if (o.customer_name) {
        const k = normalizeEntityKey(o.customer_name);
        const l = ordersByCustName.get(k);
        if (l) l.push(o);
        else ordersByCustName.set(k, [o]);
      }
    }

    return customers.map((c) => {
      const stats = getCustomerStats(c.id);
      const nameKey = normalizeEntityKey(c.name);
      const byIdSales = salesByCustId.get(c.id) || [];
      const byNameSales = nameKey ? salesByCustName.get(nameKey) || [] : [];

      let custSales: SaleRecord[];
      if (byIdSales.length > 0 && byNameSales.length > 0) {
        const seen = new Set<string>();
        custSales = [];
        for (let i = 0; i < byIdSales.length; i++) {
          seen.add(byIdSales[i].id);
          custSales.push(byIdSales[i]);
        }
        for (let i = 0; i < byNameSales.length; i++) {
          if (!seen.has(byNameSales[i].id)) custSales.push(byNameSales[i]);
        }
      } else {
        custSales = byIdSales.length > 0 ? byIdSales : byNameSales;
      }
      custSales = sortByDateOrder(custSales, (s) => s.date, "desc", (s) => s.created_at);

      const custSaleIds = new Set(custSales.map((s) => s.id));
      const custPayments = sortPaymentsAsc(payments.filter((p) => custSaleIds.has(p.sale_id)));

      // Customer orders matching ID, phone, or name
      const byIdOrders = ordersByCustId.get(c.id) || [];
      const byPhoneOrders = c.phone ? ordersByCustPhone.get(c.phone) || [] : [];
      const byNameOrders = nameKey ? ordersByCustName.get(nameKey) || [] : [];
      const seenOrd = new Set<string>();
      const rawCustOrders: typeof orders = [];
      for (let i = 0; i < byIdOrders.length; i++) {
        seenOrd.add(byIdOrders[i].id);
        rawCustOrders.push(byIdOrders[i]);
      }
      for (let i = 0; i < byPhoneOrders.length; i++) {
        if (!seenOrd.has(byPhoneOrders[i].id)) {
          seenOrd.add(byPhoneOrders[i].id);
          rawCustOrders.push(byPhoneOrders[i]);
        }
      }
      for (let i = 0; i < byNameOrders.length; i++) {
        if (!seenOrd.has(byNameOrders[i].id)) {
          seenOrd.add(byNameOrders[i].id);
          rawCustOrders.push(byNameOrders[i]);
        }
      }
      const custOrders = sortByDateOrder(rawCustOrders, (o) => o.created_at, "desc");

      const activeOrders = custOrders.filter((o) => {
        const rem = Math.max(0, o.quantity - (o.dispatched_quantity || 0));
        return rem > 0 && o.status !== "delivered";
      });

      const totalOrderedBlocks = custOrders.reduce((sum, o) => sum + (Number(o.quantity) || 0), 0);
      const totalDispatchedBlocks = custOrders.reduce(
        (sum, o) => sum + (Number(o.dispatched_quantity) || 0),
        0
      );
      const remainingOrderBlocks = custOrders.reduce(
        (sum, o) => sum + Math.max(0, (Number(o.quantity) || 0) - (Number(o.dispatched_quantity) || 0)),
        0
      );

      const totalBlocksPurchased = custSales.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);

      // Unpaid invoices and unpaid HCB type totals + aging
      let oldestUnpaidDays = 0;
      const unpaidSales: SaleRecord[] = [];
      custSales.forEach((s) => {
        const sum = getSalePaymentSummary(s.id);
        if (sum.balance > 0.01) {
          unpaidSales.push(s);
          const saleMs = new Date(s.date).getTime();
          if (!isNaN(saleMs)) {
            const diffDays = Math.max(0, Math.floor((todayMs - saleMs) / (1000 * 60 * 60 * 24)));
            if (diffDays > oldestUnpaidDays) oldestUnpaidDays = diffDays;
          }
        }
      });
      const unpaidInvoicesCount = unpaidSales.length;
      const unpaidBlocksSummary = summarizeBlockTypesSold(unpaidSales, hcbTypes);
      const nextInvoiceNo = getNextCustomerInvoiceNumber(allSaleInvoiceNos, c.name, 3, c);

      return {
        customer: c,
        stats,
        custSales,
        unpaidSales,
        custPayments,
        custOrders,
        activeOrders,
        totalOrderedBlocks,
        totalDispatchedBlocks,
        remainingOrderBlocks,
        totalBlocksPurchased,
        unpaidBlocksSummary,
        oldestUnpaidDays,
        unpaidInvoicesCount,
        nextInvoiceNo,
      };
    });
  }, [customers, getCustomerStats, sales, payments, orders, hcbTypes, getSalePaymentSummary, allSaleInvoiceNos]);

  // Global Ledger KPIs
  const globalLedgerSummary = useMemo(() => {
    const totalOutstanding = enrichedCustomers.reduce((acc, item) => acc + item.stats.balance, 0);
    const debtorsCount = enrichedCustomers.filter((item) => item.stats.balance > 0).length;
    const activeOrderCustomersCount = enrichedCustomers.filter((item) => item.remainingOrderBlocks > 0).length;
    const unpaidBlocksSummary = summarizeBlockTypesSold(
      enrichedCustomers.flatMap((item) => item.unpaidSales),
      hcbTypes
    );

    return {
      totalOutstanding,
      debtorsCount,
      activeOrderCustomersCount,
      unpaidBlocksSummary,
    };
  }, [enrichedCustomers, hcbTypes]);

  // Filtered and Sorted Customers
  const filteredCustomers = useMemo(() => {
    const list = enrichedCustomers.filter((item) => {
      const c = item.customer;
      if (filterTab === "debtors" && item.stats.balance <= 0) return false;
      if (filterTab === "active_orders" && item.remainingOrderBlocks <= 0) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        const matchName = (c.name || "").toLowerCase().includes(q);
        const matchPhone = (c.phone || "").toLowerCase().includes(q);
        const matchTin = (c.tin || "").toLowerCase().includes(q);
        const matchPlate = (c.truck_plate || "").toLowerCase().includes(q);
        const matchAddress = (c.address || "").toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchTin && !matchPlate && !matchAddress) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === "balance_desc") return b.stats.balance - a.stats.balance;
      if (sortBy === "orders_desc") return b.remainingOrderBlocks - a.remainingOrderBlocks;
      if (sortBy === "purchases_desc") return b.stats.totalPurchases - a.stats.totalPurchases;
      return a.customer.name.localeCompare(b.customer.name);
    });
  }, [enrichedCustomers, filterTab, search, sortBy]);

  // Pagination for high-performance rendering on lower-spec PCs
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 50;

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterTab, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / pageSize));
  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, currentPage, pageSize]);

  // Active Ledger Customer Enriched Data & Running Statement
  const activeLedgerData = useMemo(() => {
    if (!ledgerCust) return null;
    const found = enrichedCustomers.find((item) => item.customer.id === ledgerCust.id);
    if (!found) return null;

    // Build chronological running balance statement
    const rawEvents: Array<{
      id: string;
      date: string;
      createdAt: string;
      type: "INVOICE" | "PAYMENT";
      reference: string;
      description: string;
      methodOrStatus: string;
      debit: number;
      credit: number;
    }> = [];

    found.custSales.forEach((s) => {
      const hcb = hcbTypes.find((t) => t.id === s.hcb_type_id);
      const itemDescription =
        s.items && s.items.length > 1
          ? s.items
              .map((it) => {
                const itHcb = hcbTypes.find((t) => t.id === it.hcb_type_id);
                return `${formatNumber(it.quantity)}×${itHcb?.code || "HCB"} @ ${formatCurrency(it.unit_price)}`;
              })
              .join(" + ")
          : `${formatNumber(s.quantity)} pcs × ${hcb?.code || "HCB"} @ ${formatCurrency(s.unit_price)}`;
      rawEvents.push({
        id: `inv-${s.id}`,
        date: s.date,
        createdAt: s.created_at || s.date,
        type: "INVOICE",
        reference: s.invoice_no,
        description: itemDescription,
        methodOrStatus: s.loading_status,
        debit: s.total_price,
        credit: 0,
      });
    });

    const rawGroupedPayments = groupCustomerPayments(found.custPayments, found.custSales);

    rawGroupedPayments.forEach((grp) => {
      const description = grp.isBulk
        ? `Bulk payment (${grp.invoiceNos.length || grp.saleIds.length} sales: ${grp.invoiceNos
            .slice(0, 3)
            .join(", ")}${grp.invoiceNos.length > 3 ? ` +${grp.invoiceNos.length - 3} more` : ""})`
        : `Payment received against ${grp.invoiceNos[0] || "Account"}`;
      rawEvents.push({
        id: grp.isBulk ? `pay-grp-${grp.groupId}` : `pay-${grp.representativeId}`,
        date: grp.date,
        createdAt: grp.createdAt || grp.date,
        type: "PAYMENT",
        reference: grp.reference || grp.invoiceNos[0] || "RCPT",
        description,
        methodOrStatus: grp.method,
        debit: 0,
        credit: grp.totalAmount,
      });
    });

    rawEvents.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.type !== b.type) return a.type === "INVOICE" ? -1 : 1;
      return a.createdAt.localeCompare(b.createdAt);
    });

    let running = 0;
    const statementEntries: StatementEntry[] = rawEvents.map((ev) => {
      running = Math.max(0, running + ev.debit - ev.credit);
      return {
        ...ev,
        runningBalance: running,
      };
    });

    const groupedPayments = [...rawGroupedPayments].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || "").localeCompare(a.createdAt || "");
    });

    return {
      ...found,
      groupedPayments,
      statementEntries,
      unpaidSales: found.unpaidSales,
    };
  }, [ledgerCust, enrichedCustomers, hcbTypes, amountsHidden]);

  const buildCustomerStatementText = (item: (typeof enrichedCustomers)[number]) => {
    const blockTypeLines =
      item.unpaidBlocksSummary.byType.length > 0
        ? item.unpaidBlocksSummary.byType.map((bt) => `  - ${bt.code}: ${formatNumber(bt.quantity)} pcs`)
        : [`  - No unpaid blocks (0 pcs)`];
    const companyContact = [companyPhone ? `Tel: ${companyPhone}` : "", companyAddress]
      .filter(Boolean)
      .join(" · ");
    const lines = [
      companyName
        ? `${companyName.toUpperCase()} — Customer Account Statement`
        : "Customer Account Statement",
      companyContact || null,
      companyTin ? `TIN: ${companyTin}` : null,
      `Customer: ${item.customer.name} (${item.customer.phone})${item.customer.truck_plate ? ` · Plate: ${item.customer.truck_plate}` : ""}`,
      `Date: ${formatGregorianDate(todayISO())} (EC: ${formatDate(todayISO())})`,
      `----------------------------------------`,
      `Unpaid HCB Types (Total: ${formatNumber(item.unpaidBlocksSummary.totalBlocks)} pcs):`,
      ...blockTypeLines,
      `Total Balance Due: ${formatExactCurrency(item.stats.balance)}`,
      companyPhone ? `Tel: ${companyPhone}` : null,
    ].filter(Boolean) as string[];
    return lines.join("\n");
  };

  const handleExportCSV = () => {
    const headers = [
      "Customer Name",
      "Phone",
      "Plate Number",
      "Address",
      "Invoices Count",
      "Total Blocks Purchased",
      "Total Invoiced (ETB)",
      "Total Paid (ETB)",
      "Outstanding Balance (ETB)",
      "Remaining Order Blocks",
    ];
    const rows = filteredCustomers.map((item) => [
      `"${item.customer.name.replace(/"/g, '""')}"`,
      `"${item.customer.phone}"`,
      `"${(item.customer.truck_plate || "").replace(/"/g, '""')}"`,
      `"${(item.customer.address || "").replace(/"/g, '""')}"`,
      item.stats.salesCount,
      item.totalBlocksPurchased,
      item.stats.totalPurchases,
      item.stats.totalPaid,
      item.stats.balance,
      item.remainingOrderBlocks,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `app_customer_ledger_${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const [customerFormError, setCustomerFormError] = useState<string | null>(null);

  const handleOpenAdd = () => {
    setEditingCustomer(null);
    setDraftRecovered(false);
    setFormData({
      name: "",
      phone: "",
      tin: "",
      truck_plate: "",
      driver_name: "",
      address: "",
      invoice_prefix: "",
    });
    setCustomerFormError(null);
    setModalOpen(true);
  };

  useShortcutNew(handleOpenAdd);

  const handleOpenEdit = (c: Customer) => {
    setEditingCustomer(c);
    setDraftRecovered(false);
    setFormData({
      name: c.name || "",
      phone: c.phone || "",
      tin: c.tin || "",
      truck_plate: c.truck_plate || "",
      driver_name: c.driver_name || "",
      address: c.address || "",
      invoice_prefix: c.invoice_prefix || "",
    });
    setCustomerFormError(null);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setCustomerFormError(null);
    const cleanName = normalizeEntityName(formData.name);
    if (!cleanName) {
      setCustomerFormError("Customer / Company Name is required.");
      return;
    }

    const cleanPrefix = String(formData.invoice_prefix || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 8);

    const payload = {
      name: cleanName,
      phone: formData.phone.trim(),
      tin: formData.tin.trim() || undefined,
      truck_plate: formData.truck_plate.trim().toUpperCase() || undefined,
      driver_name: normalizeEntityName(formData.driver_name) || undefined,
      address: formData.address.trim(),
      invoice_prefix: cleanPrefix || undefined,
    };

    if (editingCustomer) {
      updateCustomer(editingCustomer.id, payload);
    } else {
      addCustomer(payload);
    }
    setFilterTab("all");
    closeCustomerModal();
  };

  const handleOpenReceivePayment = (c: Customer, specificSale?: SaleRecord) => {
    setLedgerCust(null);
    setPaymentCust(c);
    setPaymentSaleTarget(specificSale || null);
    setQuickPayOpen(true);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer Ledger & Receivables"
        subtitle=""
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={handleExportCSV} className="hidden sm:inline-flex">
              Export Ledger CSV
            </Button>
            <Button
              variant="outline"
              onClick={() => setBlankInvoice(createBlankDirectSaleTemplate())}
              className="whitespace-nowrap shrink-0"
            >
              Blank Print (New Customer)
            </Button>
            <Button
              onClick={() => {
                setPaymentCust(null);
                setPaymentSaleTarget(null);
                setQuickPayOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap shrink-0"
            >
              Collect Payment
            </Button>
            <Button onClick={handleOpenAdd} className="whitespace-nowrap shrink-0">
              New Customer
            </Button>
          </div>
        }
      />

      {/* Ledger Summary Cards: Sum of Block Types Sold by Number & Total Balance Due */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 sm:gap-3.5">
        <div className="app-card p-3.5 sm:p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] sm:text-xs font-bold uppercase text-muted-foreground">
              Unpaid HCB Types (Sum by Number)
            </p>
            <span className="text-xs font-black text-foreground tabular-nums">
              Total Unpaid: {formatNumber(globalLedgerSummary.unpaidBlocksSummary.totalBlocks)} pcs
            </span>
          </div>
          {globalLedgerSummary.unpaidBlocksSummary.byType.length === 0 ? (
            <p className="text-sm font-bold text-muted-foreground mt-2">
              0 unpaid blocks
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
              {globalLedgerSummary.unpaidBlocksSummary.byType.map((bt) => (
                <div
                  key={bt.hcbTypeId}
                  className="px-3 py-2 rounded bg-slate-50 dark:bg-white/5 border border-border/60"
                >
                  <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                    {bt.code}
                  </span>
                  <span className="text-base sm:text-lg font-black text-foreground tabular-nums">
                    {formatNumber(bt.quantity)}
                  </span>
                  <span className="ml-1 text-[10px] font-semibold text-muted-foreground">pcs</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="app-card p-3.5 sm:p-4 border-red-500/20 flex flex-col justify-center">
          <p className="text-[10px] sm:text-xs font-bold uppercase text-muted-foreground">
            Total Balance Due
          </p>
          <p className="text-lg sm:text-2xl font-black text-red-600 dark:text-red-400 tabular-nums mt-1">
            {formatCurrency(globalLedgerSummary.totalOutstanding)}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
            {globalLedgerSummary.debtorsCount} customer{globalLedgerSummary.debtorsCount === 1 ? "" : "s"} with unpaid balance
          </p>
        </div>
      </div>

      {/* Filter Tabs, Search, Sort & View Switcher */}
      <div className="app-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Interactive Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            <button
              type="button"
              onClick={() => setFilterTab("all")}
              className={`px-3 py-1.5 rounded-xl font-bold transition whitespace-nowrap cursor-pointer ${
                filterTab === "all"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
              }`}
            >
              All Customers ({customers.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterTab("debtors")}
              className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
                filterTab === "debtors"
                  ? "bg-red-600 text-white"
                  : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
              }`}
            >
              <span>Outstanding Balance ({globalLedgerSummary.debtorsCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterTab("active_orders")}
              className={`px-3 py-1.5 rounded font-bold transition whitespace-nowrap cursor-pointer ${
                filterTab === "active_orders"
                  ? "bg-blue-600 text-white"
                  : "text-muted-foreground hover:text-foreground bg-black/5 dark:bg-white/5"
              }`}
            >
              <span>Outstanding Orders ({globalLedgerSummary.activeOrderCustomersCount})</span>
            </button>
          </div>

          {/* View Mode Toggle */}
          <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 p-1 rounded">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer transition ${
                viewMode === "cards"
                  ? "bg-white dark:bg-slate-800 text-foreground border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer transition ${
                viewMode === "table"
                  ? "bg-white dark:bg-slate-800 text-foreground border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Ledger Table
            </button>
          </div>
        </div>

        {/* Search & Sort Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
          <div className="sm:col-span-8">
            <input
              type="text"
              placeholder="Search customer by company name, phone, or project site address..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="app-input h-9 text-xs"
            />
          </div>
          <div className="sm:col-span-4 flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as CustomerSortBy)}
              className="app-input h-9 text-xs"
            >
              <option value="balance_desc">Sort: Highest Balance Due</option>
              <option value="orders_desc">Sort: Highest Remaining Orders</option>
              <option value="purchases_desc">Sort: Highest Total Purchased</option>
              <option value="name_asc">Sort: Customer Name (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Customer Directory / Ledger Content */}
      {filteredCustomers.length === 0 ? (
        <EmptyState
          title="No Matching Customers Found"
          description="Register customers "
          action={
            <Button onClick={handleOpenAdd}>
              Register Customer
            </Button>
          }
        />
      ) : viewMode === "table" ? (
        /* High-Density Ledger Table View */
        <div className="app-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-slate-50/60 dark:bg-white/5 text-xs uppercase text-muted-foreground font-semibold">
                  <th className="px-3.5 py-2.5 text-left">Customer / Site</th>
                  <th className="px-3 py-2.5 text-right">Blocks Bought</th>
                  <th className="px-3 py-2.5 text-right">Total Billed</th>
                  <th className="px-3 py-2.5 text-right text-emerald-600">Total Paid</th>
                  <th className="px-3 py-2.5 text-right text-red-600">Balance Due</th>
                  <th className="px-3 py-2.5 text-right text-blue-600">Order Backlog</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {paginatedCustomers.map((item) => {
                  const { customer: c, stats } = item;
                  return (
                    <tr key={c.id} className="hover:bg-white/40 dark:hover:bg-white/5 transition">
                      <td className="px-3.5 py-3">
                        <div className="font-bold text-foreground flex items-center gap-1.5">
                          <span>{c.name}</span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border border-border bg-slate-50 dark:bg-white/5 text-muted-foreground">
                            {item.nextInvoiceNo}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                          <span>{c.phone || "No phone"}</span>
                          {c.truck_plate && (
                            <span className="font-mono font-semibold text-foreground/80">
                              · Plate: {c.truck_plate}
                            </span>
                          )}
                          {c.address && <span>· {c.address}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-bold">
                        {formatNumber(item.totalBlocksPurchased)} pcs
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-bold text-foreground">
                        {formatCurrency(stats.totalPurchases)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(stats.totalPaid)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {stats.balance > 0 ? (
                          <div>
                            <span className="font-black text-red-600 dark:text-red-400">
                              {formatCurrency(stats.balance)}
                            </span>
                            {item.oldestUnpaidDays > 0 && (
                              <span className="block text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                {item.oldestUnpaidDays}d aging
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            Settled
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {item.remainingOrderBlocks > 0 ? (
                          <span className="font-black text-blue-600 dark:text-blue-400">
                            {formatNumber(item.remainingOrderBlocks)} blks
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setBlankInvoice(createBlankDirectSaleTemplate(c, item.nextInvoiceNo))}
                            title={`Print blank goods delivery note #${item.nextInvoiceNo} for ${c.name}`}
                            className="px-2.5 py-1.5 rounded border border-border bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-foreground text-xs font-bold font-mono transition cursor-pointer whitespace-nowrap"
                          >
                            Blank ({item.nextInvoiceNo})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setLedgerCust(c);
                              setLedgerTab("unpaid");
                            }}
                            className="px-2.5 py-1.5 rounded bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition cursor-pointer"
                          >
                            Ledger
                          </button>
                          {stats.balance > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  handleGenerateAgingLetter(c, stats.balance, item.oldestUnpaidDays)
                                }
                                title="Draft formal demand notice letter for overdue aging balance"
                                className="px-2.5 py-1.5 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                              >
                                Aging Letter
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenReceivePayment(c)}
                                className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                              >
                                Pay
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(c)}
                            className="px-2.5 py-1.5 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(c.id)}
                            className="px-2.5 py-1.5 rounded border border-border text-xs font-bold text-destructive hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredCustomers.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      ) : (
        /* Rich Customer Ledger Cards Grid */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {paginatedCustomers.map((item) => {
              const { customer: c, stats } = item;
            return (
              <div key={c.id} className="app-card p-5 space-y-3.5 flex flex-col justify-between">
                <div className="space-y-3">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-black text-foreground">{c.name}</h3>
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded border border-border bg-slate-50 dark:bg-white/5 text-foreground">
                          Inv #{item.nextInvoiceNo}
                        </span>
                        {stats.balance > 0 ? (
                          <Badge tone="danger">
                            Due: {formatCurrency(stats.balance)}
                          </Badge>
                        ) : stats.totalPurchases > 0 ? (
                          <Badge tone="success">Account Settled</Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mt-1">
                        <span className="font-medium text-foreground/80">
                          Tel: {c.phone || "No phone"}
                        </span>
                        {c.tin && (
                          <>
                            <span>·</span>
                            <span className="font-mono">TIN: {c.tin}</span>
                          </>
                        )}
                        {c.truck_plate && (
                          <>
                            <span>·</span>
                            <span className="font-mono font-semibold text-foreground/80">
                              Plate: {c.truck_plate}
                            </span>
                          </>
                        )}
                        {item.oldestUnpaidDays > 0 && stats.balance > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              Oldest unpaid: {item.oldestUnpaidDays}d ago
                            </span>
                          </>
                        )}
                      </div>
                      {c.address && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Site: {c.address}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(c)}
                        title="Edit Customer"
                        className="px-2 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteId(c.id)}
                        title="Delete Customer"
                        className="px-2 py-1 rounded border border-border text-xs font-bold text-destructive hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {/* Financial Ledger Metrics */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/60 text-center">
                    <div className="p-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-border/40">
                      <p className="text-[10px] uppercase font-bold text-muted-foreground">Purchased</p>
                      <p className="text-xs sm:text-sm font-bold text-foreground tabular-nums mt-0.5">
                        {formatCurrency(stats.totalPurchases)}
                      </p>
                      <p className="text-[10px] text-muted-foreground tabular-nums">
                        {formatNumber(item.totalBlocksPurchased)} blks
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-border/40">
                      <p className="text-[10px] uppercase font-bold text-muted-foreground">Paid</p>
                      <p className="text-xs sm:text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                        {formatCurrency(stats.totalPaid)}
                      </p>
                      <p className="text-[10px] text-muted-foreground tabular-nums">
                        {item.custPayments.length} receipt{item.custPayments.length === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-black/[0.02] dark:bg-white/[0.02] border border-border/40">
                      <p className="text-[10px] uppercase font-bold text-muted-foreground">Outstanding</p>
                      <p
                        className={`text-xs sm:text-sm font-black tabular-nums mt-0.5 ${
                          stats.balance > 0
                            ? "text-red-600 dark:text-red-400"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {formatCurrency(stats.balance)}
                      </p>
                      <p className="text-[10px] text-muted-foreground tabular-nums">
                        {item.unpaidInvoicesCount} open inv.
                      </p>
                    </div>
                  </div>

                  {/* Outstanding Order Commitment Strip (if customer has orders) */}
                  {item.custOrders.length > 0 && (
                    <div className="p-2.5 rounded bg-blue-500/5 border border-blue-500/20 flex items-center justify-between text-xs">
                      <div className="truncate">
                        <span className="font-bold text-foreground">
                          Orders ({item.custOrders.length}):
                        </span>{" "}
                        <span className="text-muted-foreground tabular-nums">
                          {formatNumber(item.totalDispatchedBlocks)} / {formatNumber(item.totalOrderedBlocks)} blks delivered
                        </span>
                      </div>
                      {item.remainingOrderBlocks > 0 ? (
                        <button
                          type="button"
                          onClick={() => navigate("/orders")}
                          className="shrink-0 font-black text-blue-600 dark:text-blue-400 hover:underline tabular-nums cursor-pointer"
                        >
                          {formatNumber(item.remainingOrderBlocks)} left
                        </button>
                      ) : (
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          All Delivered
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenReceivePayment(c)}
                      className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Receive Payment
                    </button>

                    {stats.balance > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleGenerateAgingLetter(c, stats.balance, item.oldestUnpaidDays)
                        }
                        title="Draft formal demand notice letter for overdue aging balance"
                        className="px-3 py-1.5 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Aging Letter
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setBlankInvoice(createBlankDirectSaleTemplate(c, item.nextInvoiceNo))}
                      className="px-3 py-1.5 rounded border border-border bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-foreground font-bold text-xs cursor-pointer whitespace-nowrap shrink-0 font-mono"
                    >
                      Blank Inv ({item.nextInvoiceNo})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setLedgerCust(c);
                      setLedgerTab("unpaid");
                    }}
                    className="px-3 py-1.5 rounded bg-primary/10 hover:bg-primary/20 text-primary dark:text-blue-300 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Account Ledger &amp; Statement ({stats.salesCount})
                  </button>
                </div>
              </div>
            );
          })}
          </div>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={filteredCustomers.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ADD / EDIT CUSTOMER                                              */}
      {/* ========================================================================= */}
      {modalOpen && (
        <div className="fixed inset-0 z-[60] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/50">
          <div className="glass-popup w-full max-w-md my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-5 sm:p-6 pb-8 sm:pb-6 border border-slate-400 bg-white dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-black text-foreground">
                  {editingCustomer ? "Edit Customer Details" : "Register New Customer"}
                </h3>
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                </span>
              </div>
              <button
                type="button"
                onClick={closeCustomerModal}
                className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              {customerFormError && (
                <div className="p-2.5 rounded border border-red-300 bg-red-50 text-red-700 font-bold">
                  {customerFormError}
                </div>
              )}

              <div>
                <label className="app-label">Customer / Company Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Midroc Construction Project"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="app-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Phone Number (Optional)</label>
                  <input
                    type="text"
                    placeholder="0911..."
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Customer TIN (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 0012345678"
                    value={formData.tin}
                    onChange={(e) => setFormData({ ...formData, tin: e.target.value })}
                    className="app-input font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Default Truck Plate (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. AA 3-84729"
                    value={formData.truck_plate}
                    onChange={(e) => setFormData({ ...formData, truck_plate: e.target.value })}
                    className="app-input font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="app-label">Default Driver Name (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Abebe T."
                    value={formData.driver_name}
                    onChange={(e) => setFormData({ ...formData, driver_name: e.target.value })}
                    className="app-input"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Delivery Address / Project Site</label>
                <input
                  type="text"
                  placeholder="e.g. Lemikura Subcity, Site 2"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="app-input"
                />
              </div>

              <div>
                <label className="app-label">Invoice Prefix Exception (Optional)</label>
                <input
                  type="text"
                  placeholder="Default: GDN (e.g. SAN for SAN-001)"
                  value={formData.invoice_prefix || ""}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      invoice_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8),
                    })
                  }
                  className="app-input font-mono uppercase"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Leave blank for normal GDN-001 numbering. Enter a custom prefix (e.g. SAN) for exception customers.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/20 dark:border-white/10">
                <Button type="button" variant="outline" onClick={closeCustomerModal}>
                  Cancel
                </Button>
                <Button type="submit">Save Customer</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: RECEIVE CUSTOMER PAYMENT (UNIFIED QUICK PAYMENT MODAL)           */}
      {/* ========================================================================= */}
      <QuickPaymentModal
        open={quickPayOpen}
        onClose={() => {
          setQuickPayOpen(false);
          setPaymentCust(null);
          setPaymentSaleTarget(null);
        }}
        initialCustomer={paymentCust}
        initialSale={paymentSaleTarget}
      />

      {/* ========================================================================= */}
      {/* MODAL 3: COMPREHENSIVE CUSTOMER ACCOUNT LEDGER & STATEMENT                */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* MODAL 3: COMPREHENSIVE CUSTOMER ACCOUNT LEDGER & STATEMENT                */}
      {/* ========================================================================= */}
      {activeLedgerData && typeof document !== "undefined" && createPortal(
        <div
          id="app-print-portal"
          className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60"
        >
          <div className="print-modal-content glass-popup w-full max-w-4xl my-auto max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded p-4 sm:p-6 pb-8 sm:pb-6 border border-slate-400 space-y-4 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
            {/* Top Action Toolbar (Hidden when printing) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border print:hidden no-print">
              <div>
                <span className="text-[10px] font-black uppercase text-primary">
                  Customer Account Statement &amp; Running Ledger
                </span>
                <h3 className="text-base sm:text-lg font-black text-foreground">
                  {activeLedgerData.customer.name}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {activeLedgerData.customer.phone}
                  {activeLedgerData.customer.truck_plate ? (
                    <span className="font-mono font-semibold text-foreground">
                      {" "}· Plate: {activeLedgerData.customer.truck_plate}
                    </span>
                  ) : null}
                  {activeLedgerData.customer.address ? ` · ${activeLedgerData.customer.address}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeLedgerData.stats.balance > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        handleGenerateAgingLetter(
                          activeLedgerData.customer,
                          activeLedgerData.stats.balance,
                          activeLedgerData.oldestUnpaidDays
                        )
                      }
                      title="Draft formal demand notice letter for overdue aging balance"
                      className="px-2.5 py-1.5 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                    >
                      Aging Letter
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenReceivePayment(activeLedgerData.customer)}
                      className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                    >
                      Receive Payment
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => copyReceiptText(buildCustomerStatementText(activeLedgerData))}
                  className="px-2.5 py-1.5 rounded border border-border bg-white dark:bg-slate-800 text-foreground text-xs font-bold transition cursor-pointer"
                >
                  Copy
                </button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const cust = activeLedgerData.customer;
                    const invNo = activeLedgerData.nextInvoiceNo;
                    setLedgerCust(null);
                    setBlankInvoice(createBlankDirectSaleTemplate(cust, invNo));
                  }}
                >
                  Blank Inv ({activeLedgerData.nextInvoiceNo})
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    document.body.classList.add("modal-print-active");
                    window.focus();
                    window.print();
                  }}
                >
                  Print Statement
                </Button>
                <button
                  type="button"
                  onClick={() => setLedgerCust(null)}
                  className="px-2.5 py-1.5 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* Printable Statement Sheet */}
            <div
              id="printable-document-sheet"
              className="printable-document printable-flow p-5 sm:p-6 bg-white text-slate-900 rounded border-2 border-slate-900 space-y-4 print:m-0 print:p-4 print:border-2 print:border-slate-900 shadow-none"
            >
              {/* Company & Customer Header */}
              <div className="border-b-2 border-slate-900 pb-3 space-y-3">
                <div className="text-center space-y-1">
                  {companyName && (
                    <h2 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                      {companyName}
                    </h2>
                  )}
                  {(companyPhone || companyAddress) && (
                    <p className="text-sm sm:text-base text-slate-900 font-sans font-bold">
                      {[companyPhone ? `Tel: ${companyPhone}` : "", companyAddress]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {companyTin && (
                    <p className="text-sm sm:text-base text-slate-950 font-mono font-black">
                      TIN: {companyTin}
                    </p>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pt-2 border-t border-slate-300">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 font-sans block">
                      CUSTOMER ACCOUNT STATEMENT
                    </span>
                    <p className="text-base font-black text-slate-950 font-sans">
                      {activeLedgerData.customer.name}
                    </p>
                    {activeLedgerData.customer.phone && (
                      <p className="text-xs sm:text-sm text-slate-900 font-mono font-bold">
                        Phone: {activeLedgerData.customer.phone}
                      </p>
                    )}
                    {activeLedgerData.customer.tin && (
                      <p className="text-xs sm:text-sm text-slate-900 font-mono font-bold">
                        TIN: {activeLedgerData.customer.tin}
                      </p>
                    )}
                    {activeLedgerData.customer.truck_plate && (
                      <p className="text-xs sm:text-sm text-slate-900 font-mono font-bold">
                        Plate No: {activeLedgerData.customer.truck_plate}
                      </p>
                    )}
                    {activeLedgerData.customer.address && (
                      <p className="text-xs sm:text-sm text-slate-900 font-semibold">
                        Address: {activeLedgerData.customer.address}
                      </p>
                    )}
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs text-slate-800 font-bold">
                      Statement Date: {formatGregorianDate(todayISO())}
                    </p>
                    <p className="text-xs text-slate-700 font-medium">
                      EC: {formatDate(todayISO())}
                    </p>
                  </div>
                </div>
              </div>

              {/* Summary Boxes: Sum of Block Types Sold by Number & Total Balance Due */}
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-2.5">
                <div className="p-3 rounded bg-white border border-slate-400">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                    <p className="text-[10px] font-bold uppercase text-slate-600">
                      Unpaid HCB Types (By Number)
                    </p>
                    <p className="text-xs font-black text-slate-950 tabular-nums">
                      Total: {formatNumber(activeLedgerData.unpaidBlocksSummary.totalBlocks)} pcs
                    </p>
                  </div>
                  {activeLedgerData.unpaidBlocksSummary.byType.length === 0 ? (
                    <p className="text-xs text-slate-600 font-semibold mt-2">
                      0 unpaid blocks
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 mt-2">
                      {activeLedgerData.unpaidBlocksSummary.byType.map((bt) => (
                        <div
                          key={bt.hcbTypeId}
                          className="px-2 py-1 rounded border border-slate-300 bg-slate-50 text-left"
                        >
                          <span className="block text-[10px] font-bold uppercase text-slate-600">
                            {bt.code}
                          </span>
                          <span className="text-sm font-black text-slate-950 tabular-nums">
                            {formatNumber(bt.quantity)}
                          </span>
                          <span className="ml-1 text-[10px] text-slate-600">pcs</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded bg-white border border-slate-400 flex flex-col items-center justify-center text-center">
                  <p className="text-[10px] font-bold uppercase text-slate-600">
                    Total Balance Due
                  </p>
                  <p
                    className={`text-lg font-black tabular-nums mt-1 ${
                      activeLedgerData.stats.balance > 0
                        ? "text-red-700"
                        : "text-emerald-700"
                    }`}
                  >
                    {formatExactCurrency(activeLedgerData.stats.balance)}
                  </p>
                  <p className="text-[10px] text-slate-600 tabular-nums mt-0.5">
                    {activeLedgerData.unpaidInvoicesCount > 0
                      ? `${activeLedgerData.unpaidInvoicesCount} unpaid inv.`
                      : "Account Settled"}
                  </p>
                </div>
              </div>

              {/* Interactive Ledger Tabs (No-Print) */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-border no-print">
                {[
                  {
                    id: "unpaid" as const,
                    label: `Unpaid Only (${activeLedgerData.unpaidSales.length})`,
                  },
                  {
                    id: "statement" as const,
                    label: `Running Statement (${activeLedgerData.statementEntries.length})`,
                  },
                  {
                    id: "invoices" as const,
                    label: `All Invoices (${activeLedgerData.custSales.length})`,
                  },
                  {
                    id: "payments" as const,
                    label: `Payment Receipts (${activeLedgerData.groupedPayments.length})`,
                  },
                  {
                    id: "orders" as const,
                    label: `Customer Orders (${activeLedgerData.custOrders.length})`,
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLedgerTab(tab.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                      ledgerTab === tab.id
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground bg-slate-100 dark:bg-slate-800"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* PRINTABLE TAB: UNPAID INVOICES ONLY (Always prints, default view) */}
              <div className={ledgerTab === "unpaid" ? "block" : "hidden print:block"}>
                <h4 className="text-xs font-black uppercase text-muted-foreground mb-2">
                  Unpaid Invoices Statement ({activeLedgerData.unpaidSales.length})
                </h4>
                {activeLedgerData.unpaidSales.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6 border border-border rounded-xl">
                    All invoices are paid in full (0 unpaid invoices).
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-900 rounded">
                    <table className="w-full text-xs">
                      <thead className="bg-white font-bold border-b-2 border-slate-900 text-slate-950">
                        <tr>
                          <th className="p-2.5 text-left">Invoice #</th>
                          <th className="p-2.5 text-left">Date</th>
                          <th className="p-2.5 text-left">Plate #</th>
                          <th className="p-2.5 text-left">Block Type</th>
                          <th className="p-2.5 text-right">Qty</th>
                          <th className="p-2.5 text-right">Total</th>
                          <th className="p-2.5 text-right text-emerald-600">Paid</th>
                          <th className="p-2.5 text-right text-red-600 font-black">Unpaid Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {activeLedgerData.unpaidSales.map((s) => {
                          const sum = getSalePaymentSummary(s.id);
                          const rows =
                            s.items && s.items.length > 0
                              ? s.items
                              : [
                                  {
                                    hcb_type_id: s.hcb_type_id,
                                    quantity: s.quantity,
                                    unit_price: s.unit_price,
                                  },
                                ];
                          const isMulti = rows.length > 1;
                          return (
                            <React.Fragment key={s.id}>
                              {rows.map((it, idx) => {
                                const code = hcbTypes.find((t) => t.id === it.hcb_type_id)?.code || "HCB";
                                const itQty = Number(it.quantity) || 0;
                                const itPrice = Number(it.unit_price) || 0;
                                const itTotal = isMulti ? itQty * itPrice : Number(s.total_price) || itQty * itPrice;
                                const subBorder = isMulti && idx > 0 ? "border-t border-dashed border-border/60" : "";
                                return (
                                  <tr key={`${s.id}-unpaid-${idx}`}>
                                    {idx === 0 && (
                                      <>
                                        <td
                                          rowSpan={rows.length}
                                          className={`p-2.5 font-mono font-bold text-primary dark:text-blue-400 ${
                                            isMulti ? "align-top" : ""
                                          }`}
                                        >
                                          {s.invoice_no}
                                        </td>
                                        <td
                                          rowSpan={rows.length}
                                          className={`p-2.5 whitespace-nowrap ${isMulti ? "align-top" : ""}`}
                                        >
                                          <span className="font-semibold text-slate-900">{formatGregorianDate(s.date)}</span>
                                          <span className="block text-[10px] text-slate-500 font-normal">
                                            EC: {formatDate(s.date)}
                                          </span>
                                        </td>
                                        <td
                                          rowSpan={rows.length}
                                          className={`p-2.5 font-mono text-xs font-semibold text-slate-800 whitespace-nowrap ${isMulti ? "align-top" : ""}`}
                                        >
                                          {s.truck_plate || activeLedgerData.customer.truck_plate || "—"}
                                        </td>
                                      </>
                                    )}
                                    <td className={`p-2.5 font-bold ${subBorder}`}>{code}</td>
                                    <td className={`p-2.5 text-right tabular-nums font-bold ${subBorder}`}>
                                      {formatNumber(itQty)}
                                    </td>
                                    <td className={`p-2.5 text-right tabular-nums font-bold ${subBorder}`}>
                                      {formatExactCurrency(itTotal)}
                                    </td>
                                    {idx === 0 && (
                                      <>
                                        <td
                                          rowSpan={rows.length}
                                          className={`p-2.5 text-right tabular-nums font-bold text-emerald-600 ${
                                            isMulti ? "align-top" : ""
                                          }`}
                                        >
                                          {formatExactCurrency(sum.paid)}
                                        </td>
                                        <td
                                          rowSpan={rows.length}
                                          className={`p-2.5 text-right tabular-nums font-black text-red-600 ${
                                            isMulti ? "align-top" : ""
                                          }`}
                                        >
                                          {formatExactCurrency(sum.balance)}
                                        </td>
                                      </>
                                    )}
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t-2 border-slate-900 bg-white font-bold">
                        <tr>
                          <td colSpan={5} className="p-2.5 text-right">
                            Total Unpaid:
                          </td>
                          <td className="p-2.5 text-right tabular-nums">
                            {formatExactCurrency(
                              activeLedgerData.unpaidSales.reduce((acc, s) => acc + (Number(s.total_price) || 0), 0)
                            )}
                          </td>
                          <td className="p-2.5 text-right tabular-nums text-emerald-600">
                            {formatExactCurrency(
                              activeLedgerData.unpaidSales.reduce(
                                (acc, s) => acc + getSalePaymentSummary(s.id).paid,
                                0
                              )
                            )}
                          </td>
                          <td className="p-2.5 text-right tabular-nums font-black text-red-600">
                            {formatExactCurrency(
                              activeLedgerData.unpaidSales.reduce(
                                (acc, s) => acc + getSalePaymentSummary(s.id).balance,
                                0
                              )
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              {/* TAB 1: CHRONOLOGICAL RUNNING BALANCE STATEMENT (On-screen only, never printed) */}
              {ledgerTab === "statement" && (
                <div className="no-print print:hidden">
                  <h4 className="text-xs font-black uppercase text-muted-foreground mb-2">
                    Chronological Transaction Statement (Debit / Credit / Running Balance)
                  </h4>
                  {activeLedgerData.statementEntries.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6 border border-border rounded-xl">
                      No invoices or payment transactions recorded for this customer yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-border rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 dark:bg-white/10 font-bold border-b border-border">
                          <tr>
                            <th className="p-2.5 text-left">Date</th>
                            <th className="p-2.5 text-left">Type</th>
                            <th className="p-2.5 text-left">Ref #</th>
                            <th className="p-2.5 text-left">Description</th>
                            <th className="p-2.5 text-right">Billed (Debit +)</th>
                            <th className="p-2.5 text-right text-emerald-600">Paid (Credit -)</th>
                            <th className="p-2.5 text-right font-black">Running Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeLedgerData.statementEntries.map((entry) => (
                            <tr key={entry.id} className="hover:bg-slate-50/80 dark:hover:bg-white/5">
                              <td className="p-2.5 whitespace-nowrap">{formatDate(entry.date)}</td>
                              <td className="p-2.5 whitespace-nowrap font-bold">
                                <span
                                  className={
                                    entry.type === "INVOICE"
                                      ? "text-blue-600 dark:text-blue-400"
                                      : "text-emerald-600 dark:text-emerald-400"
                                  }
                                >
                                  {entry.type}
                                </span>
                              </td>
                              <td className="p-2.5 font-mono font-bold whitespace-nowrap">
                                {entry.reference}
                              </td>
                              <td className="p-2.5 text-muted-foreground">
                                {entry.description}
                                {entry.type === "PAYMENT" && entry.methodOrStatus && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-foreground/70">
                                    · {entry.methodOrStatus}
                                  </span>
                                )}
                              </td>
                              <td className="p-2.5 text-right tabular-nums font-bold">
                                {entry.debit > 0 ? formatCurrency(entry.debit) : "—"}
                              </td>
                              <td className="p-2.5 text-right tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                                {entry.credit > 0 ? formatCurrency(entry.credit) : "—"}
                              </td>
                              <td className="p-2.5 text-right tabular-nums font-black text-foreground">
                                {formatCurrency(entry.runningBalance)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t-2 border-border bg-slate-50 dark:bg-white/5 font-bold">
                          <tr>
                            <td colSpan={4} className="p-2.5 text-right">
                              Closing Account Totals:
                            </td>
                            <td className="p-2.5 text-right tabular-nums">
                              {formatCurrency(activeLedgerData.stats.totalPurchases)}
                            </td>
                            <td className="p-2.5 text-right tabular-nums text-emerald-600">
                              {formatCurrency(activeLedgerData.stats.totalPaid)}
                            </td>
                            <td className="p-2.5 text-right tabular-nums font-black text-red-600">
                              {formatCurrency(activeLedgerData.stats.balance)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: SALES INVOICES & AGING (On-screen only, never printed) */}
              {ledgerTab === "invoices" && (
                <div className="no-print print:hidden">
                  <h4 className="text-xs font-black uppercase text-muted-foreground mb-2">
                    Customer Sales Invoices ({activeLedgerData.custSales.length})
                  </h4>
                  {activeLedgerData.custSales.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6 border border-border rounded-xl">
                      No sales invoices recorded for this customer.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-border rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 dark:bg-white/10 font-bold border-b border-border">
                          <tr>
                            <th className="p-2.5 text-left">Invoice #</th>
                            <th className="p-2.5 text-left">Date</th>
                            <th className="p-2.5 text-left">Plate #</th>
                            <th className="p-2.5 text-left">Block Type</th>
                            <th className="p-2.5 text-right">Qty</th>
                            <th className="p-2.5 text-right">Total</th>
                            <th className="p-2.5 text-right text-emerald-600">Paid</th>
                            <th className="p-2.5 text-right text-red-600">Balance</th>
                            <th className="p-2.5 text-center">Status</th>
                            <th className="p-2.5 text-right no-print">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeLedgerData.custSales.map((s) => {
                            const sum = getSalePaymentSummary(s.id);
                            const rows =
                              s.items && s.items.length > 0
                                ? s.items
                                : [
                                    {
                                      hcb_type_id: s.hcb_type_id,
                                      quantity: s.quantity,
                                      unit_price: s.unit_price,
                                    },
                                  ];
                            const isMulti = rows.length > 1;
                            return (
                              <React.Fragment key={s.id}>
                                {rows.map((it, idx) => {
                                  const code = hcbTypes.find((t) => t.id === it.hcb_type_id)?.code || "HCB";
                                  const itQty = Number(it.quantity) || 0;
                                  const itPrice = Number(it.unit_price) || 0;
                                  const itTotal = isMulti ? itQty * itPrice : Number(s.total_price) || itQty * itPrice;
                                  const subBorder = isMulti && idx > 0 ? "border-t border-dashed border-border/60" : "";
                                  return (
                                    <tr key={`${s.id}-inv-${idx}`}>
                                      {idx === 0 && (
                                        <>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 font-mono font-bold text-primary dark:text-blue-400 ${
                                              isMulti ? "align-top" : ""
                                            }`}
                                          >
                                            {s.invoice_no}
                                          </td>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 whitespace-nowrap ${isMulti ? "align-top" : ""}`}
                                          >
                                            {formatDate(s.date)}
                                          </td>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 font-mono text-xs font-semibold text-foreground whitespace-nowrap ${isMulti ? "align-top" : ""}`}
                                          >
                                            {s.truck_plate || activeLedgerData.customer.truck_plate || "—"}
                                          </td>
                                        </>
                                      )}
                                      <td className={`p-2.5 font-bold ${subBorder}`}>{code}</td>
                                      <td className={`p-2.5 text-right tabular-nums font-bold ${subBorder}`}>
                                        {formatNumber(itQty)}
                                      </td>
                                      <td className={`p-2.5 text-right tabular-nums font-bold ${subBorder}`}>
                                        {formatCurrency(itTotal)}
                                      </td>
                                      {idx === 0 && (
                                        <>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 text-right tabular-nums font-bold text-emerald-600 ${
                                              isMulti ? "align-top" : ""
                                            }`}
                                          >
                                            {formatCurrency(sum.paid)}
                                          </td>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 text-right tabular-nums font-black text-red-600 ${
                                              isMulti ? "align-top" : ""
                                            }`}
                                          >
                                            {formatCurrency(sum.balance)}
                                          </td>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 text-center ${isMulti ? "align-top" : ""}`}
                                          >
                                            <Badge
                                              tone={
                                                sum.status === "Paid"
                                                  ? "success"
                                                  : sum.status === "Partial"
                                                  ? "warning"
                                                  : "danger"
                                              }
                                            >
                                              {sum.status}
                                            </Badge>
                                          </td>
                                          <td
                                            rowSpan={rows.length}
                                            className={`p-2.5 text-right no-print ${isMulti ? "align-top" : ""}`}
                                          >
                                            {sum.balance > 0 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleOpenReceivePayment(activeLedgerData.customer, s)
                                                }
                                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                              >
                                                Pay Invoice
                                              </button>
                                            )}
                                          </td>
                                        </>
                                      )}
                                    </tr>
                                  );
                                })}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: PAYMENT RECEIPTS (On-screen only, never printed) */}
              {ledgerTab === "payments" && (
                <div className="no-print print:hidden">
                  <h4 className="text-xs font-black uppercase text-muted-foreground mb-2">
                    Payment Installment Receipts ({activeLedgerData.groupedPayments.length})
                  </h4>
                  {activeLedgerData.groupedPayments.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6 border border-border rounded-xl">
                      No payment receipts recorded for this customer yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-border rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 dark:bg-white/10 font-bold border-b border-border">
                          <tr>
                            <th className="p-2.5 text-left">REC #</th>
                            <th className="p-2.5 text-left">Date</th>
                            <th className="p-2.5 text-left">Linked Invoice</th>
                            <th className="p-2.5 text-left">Method</th>
                            <th className="p-2.5 text-left">Note</th>
                            <th className="p-2.5 text-right">Amount Received</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeLedgerData.groupedPayments.map((grp) => {
                            const invSummary = grp.isBulk
                              ? `Bulk (${grp.invoiceNos.length || grp.saleIds.length} sales: ${grp.invoiceNos
                                  .slice(0, 3)
                                  .join(", ")}${
                                  grp.invoiceNos.length > 3 ? ` +${grp.invoiceNos.length - 3} more` : ""
                                })`
                              : grp.invoiceNos[0] || "Account";
                            return (
                              <tr key={grp.groupId}>
                                <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                  {grp.reference || "—"}
                                </td>
                                <td className="p-2.5 whitespace-nowrap">{formatDate(grp.date)}</td>
                                <td
                                  className="p-2.5 font-mono font-bold"
                                  title={grp.invoiceNos.join(", ")}
                                >
                                  {invSummary}
                                </td>
                                <td className="p-2.5 font-bold">{grp.method}</td>
                                <td className="p-2.5 text-muted-foreground">
                                  {grp.note || "—"}
                                </td>
                                <td className="p-2.5 text-right tabular-nums font-black text-emerald-600">
                                  {formatCurrency(grp.totalAmount)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="border-t-2 border-border bg-slate-50 dark:bg-white/5 font-bold">
                          <tr>
                            <td colSpan={5} className="p-2.5 text-right">
                              Total Received:
                            </td>
                            <td className="p-2.5 text-right tabular-nums font-black text-emerald-600">
                              {formatCurrency(
                                activeLedgerData.groupedPayments.reduce(
                                  (sum, grp) => sum + grp.totalAmount,
                                  0
                                )
                              )}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: CUSTOMER ORDERS & REMAINING DISPATCHES (On-screen only, never printed) */}
              {ledgerTab === "orders" && (
                <div className="no-print print:hidden">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-black uppercase text-muted-foreground">
                      Customer Order Bookings &amp; Remaining Dispatches ({activeLedgerData.custOrders.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerCust(null);
                        navigate("/orders");
                      }}
                      className="text-xs font-bold text-primary hover:underline cursor-pointer no-print"
                    >
                      Open Orders &amp; Dispatch Center
                    </button>
                  </div>
                  {activeLedgerData.custOrders.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-6 border border-border rounded-xl">
                      No orders booked for this customer.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-border rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-100 dark:bg-white/10 font-bold border-b border-border">
                          <tr>
                            <th className="p-2.5 text-left">Order #</th>
                            <th className="p-2.5 text-left">Date</th>
                            <th className="p-2.5 text-left">Block Type</th>
                            <th className="p-2.5 text-right">Contract Qty</th>
                            <th className="p-2.5 text-right text-emerald-600">Dispatched</th>
                            <th className="p-2.5 text-right text-blue-600 font-black">Remaining</th>
                            <th className="p-2.5 text-right">Contract Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {activeLedgerData.custOrders.map((o) => {
                            const hcb = hcbTypes.find((t) => t.id === o.hcb_type_id);
                            const disp = o.dispatched_quantity || 0;
                            const rem = Math.max(0, o.quantity - disp);
                            const blockTypeLabel =
                              o.items && o.items.length > 0
                                ? o.items
                                    .map((it) => {
                                      const t = hcbTypes.find((x) => x.id === it.hcb_type_id);
                                      return `${t?.code || it.hcb_type_id} (${formatNumber(it.quantity)})`;
                                    })
                                    .join(", ")
                                : hcb?.code || o.hcb_type_id;
                            return (
                              <tr key={o.id}>
                                <td className="p-2.5 font-mono font-bold text-foreground">
                                  {o.order_number}
                                </td>
                                <td className="p-2.5 whitespace-nowrap">{formatDate(o.created_at)}</td>
                                <td className="p-2.5 font-bold">
                                  {blockTypeLabel}
                                </td>
                                <td className="p-2.5 text-right tabular-nums font-bold">
                                  {formatNumber(o.quantity)}
                                </td>
                                <td className="p-2.5 text-right tabular-nums font-bold text-emerald-600">
                                  {formatNumber(disp)}
                                </td>
                                <td className="p-2.5 text-right tabular-nums font-black text-blue-600">
                                  {formatNumber(rem)}
                                </td>
                                <td className="p-2.5 text-right tabular-nums font-bold">
                                  {o.total_price ? formatCurrency(o.total_price) : "Pending Quote"}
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

              {/* Printable Signature Footer */}
              <div className="pt-6 border-t-2 border-slate-900 flex flex-wrap items-end justify-between gap-4 text-[10px] text-slate-600 font-sans">
                <div>
                  <p className="font-bold text-slate-800 uppercase">
                    {companyName ? `Prepared By (${companyName})` : "Prepared By"}
                  </p>
                  <div className="h-8 border-b border-dashed border-slate-400 w-48 mt-1" />
                </div>
                <div className="text-right">
                  {companyName && (
                    <p className="font-bold text-slate-800 uppercase">{companyName}</p>
                  )}
                  {(companyPhone || companyAddress) && (
                    <p className="text-slate-600">
                      {[companyPhone ? `Tel: ${companyPhone}` : "", companyAddress]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Customer?"
        description="Are you sure you want to remove this customer record? Customers with linked sales cannot be deleted."
        onConfirm={() => {
          if (deleteId) {
            deleteCustomer(deleteId);
            setDeleteId(null);
          }
        }}
      />

      {blankInvoice && (
        <DeliveryInvoiceModal data={blankInvoice} onClose={() => setBlankInvoice(null)} />
      )}

      {agingLetterPreview && (
        <OfficialLetterModal
          letter={agingLetterPreview}
          onUpdateFontSize={handleUpdateLetterFontSize}
          onClose={() => setAgingLetterPreview(null)}
        />
      )}
    </div>
  );
}
