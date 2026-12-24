import { useEffect, useMemo, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link } from "react-router-dom";
import { useData } from "../../context/DataContext";
import { useLanguage } from "../../context/LanguageContext";
import type { InternalTransferRecord } from "../../types";
import {
  EXTERNAL_DEPOSIT_SOURCE,
  PENDING_UNASSIGNED_TRANSFER_LABEL,
  UNASSIGNED_TRANSFER_BANK_ID,
  formatBankAccountLabel,
  getConfiguredBankAccounts,
  isExternalDepositSource,
  isUnassignedTransferAccount,
  matchPaymentMethodToBankAccount,
} from "../../lib/bankAccounts";
import {
  buildBankStatementReport,
  type BankStatementEntry,
} from "../../lib/bankStatement";
import { buildCashBookReport } from "../../lib/cashBook";
import { getCompanyPrintDetails } from "../../lib/constants";
import {
  formatCurrency,
  formatExactCurrency,
  formatDate,
  formatDateWithDay,
  formatGregorianDateWithDay,
  isoDate,
  todayISO,
  useAmountsHidden,
} from "../../lib/format";
import { notifyError } from "../../lib/notify";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { Button } from "../common/Button";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EmptyState } from "../common/EmptyState";

type DatePreset = "week" | "month" | "year" | "all";

function getRangeForPreset(preset: DatePreset): { from: string; to: string } {
  if (preset === "all") return { from: "", to: "" };
  const now = new Date();
  const to = todayISO();
  if (preset === "week") {
    const sunday = new Date(now);
    sunday.setDate(now.getDate() - now.getDay());
    return { from: isoDate(sunday), to };
  }
  if (preset === "month") {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: isoDate(firstDay), to };
  }
  const firstDayYear = new Date(now.getFullYear(), 0, 1);
  return { from: isoDate(firstDayYear), to };
}

function escapeCsv(val: string | number): string {
  const str = String(val ?? "");
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function BankStatementView() {
  const amountsHidden = useAmountsHidden();
  const { t, lang } = useLanguage();
  const {
    company,
    payments = [],
    sales = [],
    expenses = [],
    labourPayments = [],
    supplierPayments = [],
    materialPurchases = [],
    pumicePurchases = [],
    manualVatSales = [],
    vatPurchases = [],
    taxSettlements = [],
    internalTransfers = [],
    addInternalTransfer,
    updateInternalTransfer,
    deleteInternalTransfer,
    hiddenBankStatementIds = [],
    hideBankStatementEntry,
    hideBankStatementEntriesBulk,
    restoreBankStatementEntry,
    restoreAllBankStatementEntries,
  } = useData();

  const bankAccounts = useMemo(() => getConfiguredBankAccounts(company), [company]);
  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);
  const displayCompanyName =
    lang === "am" && company?.company_name_am?.trim() ? company.company_name_am.trim() : companyName;

  const [viewMode, setViewMode] = useState<"banks" | "cash">("banks");
  const [selectedBankId, setSelectedBankId] = useState<string>("all");
  const [directionFilter, setDirectionFilter] = useState<"all" | "in" | "out">("all");
  const [preset, setPreset] = useState<DatePreset>("month");
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>(() =>
    getRangeForPreset("month")
  );
  const [search, setSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<BankStatementEntry | null>(null);
  const [pendingDeleteTransfer, setPendingDeleteTransfer] = useState<{ id: string; amount: number } | null>(null);
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  const [pendingBulkDelete, setPendingBulkDelete] = useState<{ ids: string[]; label: string } | null>(
    null
  );
  const [showHiddenEntries, setShowHiddenEntries] = useState(false);

  // Internal Transfer Modal State (Cash <-> Bank or Bank <-> Bank)
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferDate, setTransferDate] = useState(todayISO());
  const [transferFrom, setTransferFrom] = useState("Cash");
  const [transferTo, setTransferTo] = useState("");
  const [transferAmount, setTransferAmount] = useState<string>("");
  const [transferRefNo, setTransferRefNo] = useState("");
  const [transferNotes, setTransferNotes] = useState("");

  // Deposit to Account Modal State (External/Owner deposit or Cash/Bank deposit into an account)
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depositDate, setDepositDate] = useState(todayISO());
  const [depositAccount, setDepositAccount] = useState("");
  const [depositSourceMode, setDepositSourceMode] = useState<"external" | "cash" | "bank">("external");
  const [depositFromBank, setDepositFromBank] = useState("");
  const [depositDepositorName, setDepositDepositorName] = useState("");
  const [depositAmount, setDepositAmount] = useState<string>("");
  const [depositRefNo, setDepositRefNo] = useState("");
  const [depositNotes, setDepositNotes] = useState("");

  // Assign Bank Modal State for Unassigned Transfers
  const [assigningTransfer, setAssigningTransfer] = useState<InternalTransferRecord | null>(null);
  const [assignBankTarget, setAssignBankTarget] = useState("");
  const [assignDate, setAssignDate] = useState("");
  const [assignRefNo, setAssignRefNo] = useState("");
  const [assignNotes, setAssignNotes] = useState("");

  // Isolate printable modal during window.print()
  useEffect(() => {
    if (printModalOpen) {
      document.body.classList.add("modal-print-active");
    } else {
      document.body.classList.remove("modal-print-active");
    }
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, [printModalOpen]);

  const handleSelectPreset = (next: DatePreset) => {
    setPreset(next);
    setDateRange(getRangeForPreset(next));
  };

  const report = useMemo(
    () =>
      buildBankStatementReport({
        bankAccounts,
        payments,
        sales,
        expenses,
        labourPayments,
        supplierPayments,
        materialPurchases,
        pumicePurchases,
        manualVatSales,
        vatPurchases,
        taxSettlements,
        internalTransfers,
        dateFrom: dateRange.from || undefined,
        dateTo: dateRange.to || undefined,
        selectedBankId,
        excludedEntryIds: hiddenBankStatementIds,
      }),
    [
      bankAccounts,
      payments,
      sales,
      expenses,
      labourPayments,
      supplierPayments,
      materialPurchases,
      pumicePurchases,
      manualVatSales,
      vatPurchases,
      taxSettlements,
      internalTransfers,
      dateRange.from,
      dateRange.to,
      selectedBankId,
      hiddenBankStatementIds,
    ]
  );

  const hiddenEntriesList = useMemo(() => {
    if (hiddenBankStatementIds.length === 0 || !showHiddenEntries) return [];
    const full = buildBankStatementReport({
      bankAccounts,
      payments,
      sales,
      expenses,
      labourPayments,
      supplierPayments,
      materialPurchases,
      pumicePurchases,
      manualVatSales,
      vatPurchases,
      taxSettlements,
      internalTransfers,
    });
    const byId = new Map<string, BankStatementEntry>();
    for (const e of full.entries) {
      byId.set(e.id, e);
    }
    return hiddenBankStatementIds.map((id) => ({
      id,
      entry: byId.get(id) || null,
    }));
  }, [
    hiddenBankStatementIds,
    showHiddenEntries,
    bankAccounts,
    payments,
    sales,
    expenses,
    labourPayments,
    supplierPayments,
    materialPurchases,
    pumicePurchases,
    manualVatSales,
    vatPurchases,
    taxSettlements,
    internalTransfers,
  ]);

  const cashReport = useMemo(
    () =>
      buildCashBookReport({
        cashOpeningBalance: Number(company?.cash_opening_balance) || 0,
        payments,
        sales,
        expenses,
        labourPayments,
        supplierPayments,
        materialPurchases,
        pumicePurchases,
        manualVatSales,
        vatPurchases,
        taxSettlements,
        internalTransfers,
        dateFrom: dateRange.from || undefined,
        dateTo: dateRange.to || undefined,
      }),
    [
      company?.cash_opening_balance,
      payments,
      sales,
      expenses,
      labourPayments,
      supplierPayments,
      materialPurchases,
      pumicePurchases,
      manualVatSales,
      vatPurchases,
      taxSettlements,
      internalTransfers,
      dateRange.from,
      dateRange.to,
    ]
  );

  const displayedCashEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = cashReport.entries.filter((entry) => {
      if (directionFilter !== "all" && entry.direction !== directionFilter) return false;
      if (q) {
        const hay = [entry.date, entry.source, entry.reference, entry.party, entry.description]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortOrder === "desc" ? [...list].reverse() : list;
  }, [cashReport.entries, directionFilter, search, sortOrder]);

  const cashFilteredTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const e of displayedCashEntries) {
      totalIn += e.in_amount;
      totalOut += e.out_amount;
    }
    return {
      totalIn: Math.round(totalIn * 100) / 100,
      totalOut: Math.round(totalOut * 100) / 100,
    };
  }, [displayedCashEntries]);

  const unassignedSummary = report.summaries.find((s) => s.bank_id === UNASSIGNED_TRANSFER_BANK_ID);
  const unassignedEntryIds = useMemo(
    () =>
      report.entries
        .filter((entry) => entry.bank_id === UNASSIGNED_TRANSFER_BANK_ID)
        .map((entry) => entry.id),
    [report.entries]
  );

  const transferAccountOptions = useMemo(() => {
    const opts = [{ value: "Cash", label: `Cash on Hand (Bal: ${formatCurrency(cashReport.closingBalance)})` }];
    bankAccounts.forEach((b) => {
      const label = formatBankAccountLabel(b);
      const summary = report.summaries.find((s) => s.bank_id === b.id);
      const bal = summary ? summary.closing_balance : Number(b.opening_balance) || 0;
      opts.push({
        value: label,
        label: `${label} (Bal: ${formatCurrency(bal)})`,
      });
    });
    return opts;
  }, [bankAccounts, report.summaries, cashReport.closingBalance, amountsHidden]);

  const transferFromOptions = useMemo(() => {
    const unassignedBal = unassignedSummary ? unassignedSummary.closing_balance : 0;
    return [
      ...transferAccountOptions,
      {
        value: PENDING_UNASSIGNED_TRANSFER_LABEL,
        label: `${PENDING_UNASSIGNED_TRANSFER_LABEL} (Bal: ${formatCurrency(unassignedBal)})`,
      },
    ];
  }, [transferAccountOptions, unassignedSummary, amountsHidden]);

  const openTransferModal = () => {
    setTransferDate(todayISO());
    setTransferFrom("Cash");
    setTransferTo(bankAccounts[0] ? formatBankAccountLabel(bankAccounts[0]) : "");
    setTransferAmount("");
    setTransferRefNo("");
    setTransferNotes("");
    setTransferModalOpen(true);
  };

  const openTransferFromUnassignedModal = (amount?: number) => {
    setTransferDate(todayISO());
    setTransferFrom(PENDING_UNASSIGNED_TRANSFER_LABEL);
    setTransferTo(bankAccounts[0] ? formatBankAccountLabel(bankAccounts[0]) : "Cash");
    setTransferAmount(amount && amount > 0 ? String(Math.round(amount * 100) / 100) : "");
    setTransferRefNo("");
    setTransferNotes("Transfer from Unassigned Transfer to bank account");
    setTransferModalOpen(true);
  };

  const handleSaveTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(transferAmount);
    if (!amt || amt <= 0) {
      notifyError("Enter a valid transfer amount greater than 0.");
      return;
    }
    if (!transferFrom || !transferTo || transferFrom === transferTo) {
      notifyError("Select different source and destination accounts.");
      return;
    }
    const ok = addInternalTransfer({
      date: transferDate,
      entry_type: "transfer",
      from_account: transferFrom,
      to_account: transferTo,
      amount: amt,
      reference_no: transferRefNo.trim() || undefined,
      notes: transferNotes.trim() || undefined,
    });
    if (ok) {
      setTransferModalOpen(false);
    }
  };

  const openAssignTransferModal = (tr: InternalTransferRecord) => {
    const defaultBank = bankAccounts[0] ? formatBankAccountLabel(bankAccounts[0]) : "";
    setAssigningTransfer(tr);
    setAssignBankTarget(defaultBank);
    setAssignDate(tr.date || todayISO());
    setAssignRefNo(tr.reference_no || "");
    setAssignNotes(tr.notes || "");
  };

  const handleSaveAssignTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningTransfer) return;
    if (!assignBankTarget) {
      notifyError("Select a bank account to assign this transfer to.");
      return;
    }
    const ok = updateInternalTransfer(assigningTransfer.id, {
      to_account: assignBankTarget,
      date: assignDate || assigningTransfer.date,
      reference_no: assignRefNo.trim() || undefined,
      notes: assignNotes.trim() || undefined,
    });
    if (ok) {
      setAssigningTransfer(null);
    }
  };

  const openDepositModal = (preferredAccount?: string) => {
    const selectedSummary =
      selectedBankId !== "all"
        ? report.summaries.find((s) => s.bank_id === selectedBankId)
        : undefined;
    const defaultTarget =
      preferredAccount ||
      (viewMode === "cash"
        ? "Cash"
        : selectedSummary && !selectedSummary.is_unassigned
        ? selectedSummary.label
        : bankAccounts[0]
        ? formatBankAccountLabel(bankAccounts[0])
        : "Cash");

    setDepositDate(todayISO());
    setDepositAccount(defaultTarget);
    setDepositSourceMode("external");
    setDepositFromBank(
      bankAccounts.find((b) => formatBankAccountLabel(b) !== defaultTarget)
        ? formatBankAccountLabel(
            bankAccounts.find((b) => formatBankAccountLabel(b) !== defaultTarget)!
          )
        : ""
    );
    setDepositDepositorName("");
    setDepositAmount("");
    setDepositRefNo("");
    setDepositNotes("");
    setDepositModalOpen(true);
  };

  const handleSaveDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(depositAmount);
    if (!amt || amt <= 0) {
      notifyError("Enter a valid deposit amount greater than 0.");
      return;
    }
    if (!depositAccount) {
      notifyError("Select the destination account to deposit into.");
      return;
    }

    if (depositSourceMode === "external") {
      const ok = addInternalTransfer({
        date: depositDate,
        entry_type: "deposit",
        from_account: depositDepositorName.trim() || EXTERNAL_DEPOSIT_SOURCE,
        to_account: depositAccount,
        amount: amt,
        reference_no: depositRefNo.trim() || undefined,
        notes: depositNotes.trim() || undefined,
      });
      if (ok) setDepositModalOpen(false);
      return;
    }

    const fromAcc = depositSourceMode === "cash" ? "Cash" : depositFromBank;
    if (!fromAcc) {
      notifyError("Select the source account.");
      return;
    }
    if (fromAcc.toLowerCase() === depositAccount.toLowerCase()) {
      notifyError("Source and destination accounts cannot be identical.");
      return;
    }
    const ok = addInternalTransfer({
      date: depositDate,
      entry_type: "transfer",
      from_account: fromAcc,
      to_account: depositAccount,
      amount: amt,
      reference_no: depositRefNo.trim() || undefined,
      notes: depositNotes.trim() || undefined,
    });
    if (ok) {
      setDepositModalOpen(false);
    }
  };

  const displayedEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = report.entries.filter((entry) => {
      if (directionFilter !== "all" && entry.direction !== directionFilter) return false;
      if (q) {
        const hay = [
          entry.date,
          entry.bank_label,
          entry.source,
          entry.reference,
          entry.party,
          entry.description,
          entry.raw_method,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortOrder === "desc" ? [...list].reverse() : list;
  }, [report.entries, directionFilter, search, sortOrder]);

  const filteredTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const e of displayedEntries) {
      totalIn += e.in_amount;
      totalOut += e.out_amount;
    }
    return {
      totalIn: Math.round(totalIn * 100) / 100,
      totalOut: Math.round(totalOut * 100) / 100,
    };
  }, [displayedEntries]);

  const displayedEntryIdSet = useMemo(
    () => new Set(displayedEntries.map((e) => e.id)),
    [displayedEntries]
  );
  const selectedEntryIdSet = useMemo(() => new Set(selectedEntryIds), [selectedEntryIds]);
  const selectedInView = useMemo(
    () => selectedEntryIds.filter((id) => displayedEntryIdSet.has(id)),
    [selectedEntryIds, displayedEntryIdSet]
  );
  const allDisplayedSelected =
    displayedEntries.length > 0 && selectedInView.length === displayedEntries.length;

  const toggleEntrySelection = (id: string) => {
    setSelectedEntryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllDisplayed = () => {
    if (allDisplayedSelected) {
      setSelectedEntryIds((prev) => prev.filter((id) => !displayedEntryIdSet.has(id)));
    } else {
      setSelectedEntryIds((prev) =>
        Array.from(new Set([...prev, ...displayedEntries.map((e) => e.id)]))
      );
    }
  };

  const selectedBankSummary =
    selectedBankId !== "all"
      ? report.summaries.find((s) => s.bank_id === selectedBankId) || null
      : null;

  const outOfBalanceBanks = useMemo(
    () => report.summaries.filter((s) => s.is_out_of_balance),
    [report.summaries]
  );

  const dippedNegativeBanks = useMemo(
    () => report.summaries.filter((s) => !s.is_out_of_balance && s.has_negative_running_balance),
    [report.summaries]
  );

  const hasOutOfBalanceAlert =
    outOfBalanceBanks.length > 0 ||
    dippedNegativeBanks.length > 0 ||
    report.negativeEntryCount > 0 ||
    report.hasUnassignedTransfers;

  const isRowFiltered = directionFilter !== "all" || Boolean(search.trim());

  const datePeriodLabel =
    dateRange.from || dateRange.to
      ? `${dateRange.from ? formatDate(dateRange.from) : "Start"} – ${
          dateRange.to ? formatDate(dateRange.to) : "Today"
        }`
      : t("All Dates", "ሁሉም ቀናት");

  const handleOpenAndPrint = () => {
    flushSync(() => {
      setPrintModalOpen(true);
    });
    document.body.classList.add("modal-print-active");
    window.focus();
    window.print();
  };

  const handleExportCsv = () => {
    if (viewMode === "cash") {
      const headers = [
        "Date",
        "Account",
        "Source",
        "Ref #",
        "Party",
        "Description",
        "In (ETB)",
        "Out (ETB)",
        "Running Balance (ETB)",
      ];
      const rows: string[][] = [
        headers,
        [
          dateRange.from || "Start",
          "Cash on Hand",
          "Opening Balance",
          "-",
          "Opening Balance Carried Forward",
          "",
          "",
          "",
          cashReport.periodOpeningBalance.toFixed(2),
        ],
        ...displayedCashEntries.map((e) => [
          e.date,
          "Cash on Hand",
          e.source,
          e.reference,
          e.party,
          e.description,
          e.in_amount > 0 ? e.in_amount.toFixed(2) : "",
          e.out_amount > 0 ? e.out_amount.toFixed(2) : "",
          e.running_balance.toFixed(2),
        ]),
      ];
      const csvContent = rows.map((r) => r.map(escapeCsv).join(",")).join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Cash_Book_Statement_${todayISO()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }

    const headers = [
      "Date",
      "Bank Account",
      "Source",
      "Ref #",
      "Party",
      "Description",
      "In (ETB)",
      "Out (ETB)",
      "Running Balance (ETB)",
    ];
    const rows: string[][] = [
      headers,
      [
        dateRange.from || "Start",
        selectedBankSummary ? selectedBankSummary.label : "All Bank Accounts",
        "Opening Balance",
        "-",
        "Opening Balance Carried Forward",
        "",
        "",
        "",
        report.totalOpeningBalance.toFixed(2),
      ],
      ...displayedEntries.map((e) => [
        e.date,
        e.bank_label,
        e.source,
        e.reference,
        e.party,
        e.description,
        e.in_amount > 0 ? e.in_amount.toFixed(2) : "",
        e.out_amount > 0 ? e.out_amount.toFixed(2) : "",
        e.running_balance.toFixed(2),
      ]),
    ];
    const csvContent = rows.map((r) => r.map(escapeCsv).join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const bankSlug = selectedBankSummary
      ? selectedBankSummary.bank_name.replace(/[^a-z0-9]+/gi, "_")
      : "All_Banks";
    link.download = `Bank_Statement_${bankSlug}_${todayISO()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderCashLedgerTable = (compactForPrint = false) => {
    const fmt = compactForPrint ? formatExactCurrency : formatCurrency;
    return (
    <table className={`w-full text-left ${compactForPrint ? "text-[11px]" : "text-xs"}`}>
      <thead
        className={`border-b-2 border-slate-900 text-[10px] uppercase font-black tracking-wider ${
          compactForPrint ? "bg-white text-slate-950" : "bg-slate-100 text-slate-700 border-b border-slate-300"
        }`}
      >
        <tr>
          <th className="px-2.5 py-2">{t("Date", "ቀን")}</th>
          <th className="px-2.5 py-2">{t("Type / Source", "ምንጭ")}</th>
          <th className="px-2.5 py-2">{t("Ref #", "መለያ")}</th>
          <th className="px-2.5 py-2">{t("Party / Description", "አካል / መግለጫ")}</th>
          <th className="px-2.5 py-2 text-right text-emerald-800">{t("In (+)", "ገቢ (+)")}</th>
          <th className="px-2.5 py-2 text-right text-rose-800">{t("Out (−)", "ወጪ (−)")}</th>
          <th className="px-2.5 py-2 text-right">{t("Cash Balance", "የጥሬ ገንዘብ ቀሪ")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200">
        {sortOrder === "asc" && !isRowFiltered && (
          <tr className="bg-slate-50/80 font-bold text-slate-700 print-keep-together">
            <td className="px-2.5 py-2 font-mono">{dateRange.from ? formatDate(dateRange.from) : "Start"}</td>
            <td className="px-2.5 py-2 uppercase text-[10px]">{t("Opening Balance", "መነሻ ቀሪ ሂሳብ")}</td>
            <td className="px-2.5 py-2 font-mono">—</td>
            <td className="px-2.5 py-2">{t("Cash on hand brought forward", "ከቀድሞ የመጣ ጥሬ ገንዘብ")}</td>
            <td className="px-2.5 py-2 text-right font-mono">—</td>
            <td className="px-2.5 py-2 text-right font-mono">—</td>
            <td className="px-2.5 py-2 text-right font-mono font-black tabular-nums">
              {fmt(cashReport.periodOpeningBalance)}
            </td>
          </tr>
        )}

        {displayedCashEntries.map((entry) => {
          const isRowNegative = entry.running_balance < 0;
          return (
            <tr
              key={entry.id}
              className={`transition-colors print-keep-together ${
                isRowNegative && !compactForPrint
                  ? "bg-rose-50/80 hover:bg-rose-100/80"
                  : "hover:bg-slate-50/90"
              }`}
            >
              <td className="px-2.5 py-2 font-mono whitespace-nowrap text-slate-800">
                {formatDate(entry.date)}
              </td>
              <td className="px-2.5 py-2 whitespace-nowrap">
                <span
                  className={`font-bold text-[11px] ${
                    entry.direction === "in" ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {entry.source}
                </span>
              </td>
              <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                {entry.reference}
              </td>
              <td className="px-2.5 py-2">
                <div className="font-bold text-foreground">{entry.party}</div>
                {entry.description && (
                  <div className="text-[11px] text-muted-foreground">{entry.description}</div>
                )}
              </td>
              <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                {entry.in_amount > 0 ? `+${fmt(entry.in_amount)}` : "—"}
              </td>
              <td className="px-2.5 py-2 text-right font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
                {entry.out_amount > 0 ? `−${fmt(entry.out_amount)}` : "—"}
              </td>
              <td
                className={`px-2.5 py-2 text-right font-mono font-black tabular-nums whitespace-nowrap ${
                  isRowNegative ? "text-rose-700" : "text-foreground"
                }`}
              >
                <div>{fmt(entry.running_balance)}</div>
                {isRowNegative && (
                  <span className="inline-block text-[9px] font-black uppercase tracking-wider text-rose-700">
                    {compactForPrint ? "(OOB)" : t("Out of Balance", "ከሂሳብ በላይ")}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot className="bg-slate-100 border-t-2 border-slate-900 font-black text-foreground print-keep-together">
        <tr>
          <td colSpan={4} className="px-2.5 py-2.5 uppercase tracking-wider text-[11px]">
            {isRowFiltered
              ? `Filtered Cash Totals (${displayedCashEntries.length} transactions)`
              : `Period Cash Totals (${displayedCashEntries.length} transactions)`}
          </td>
          <td className="px-2.5 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
            +{fmt(isRowFiltered ? cashFilteredTotals.totalIn : cashReport.totalIn)}
          </td>
          <td className="px-2.5 py-2.5 text-right font-mono text-rose-700 tabular-nums whitespace-nowrap">
            −{fmt(isRowFiltered ? cashFilteredTotals.totalOut : cashReport.totalOut)}
          </td>
          <td
            className={`px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
              !isRowFiltered && cashReport.closingBalance < 0 ? "text-rose-700" : ""
            }`}
          >
            {isRowFiltered ? "—" : fmt(cashReport.closingBalance)}
          </td>
        </tr>
      </tfoot>
    </table>
    );
  };

  const renderLedgerTable = (compactForPrint = false) => {
    const fmt = compactForPrint ? formatExactCurrency : formatCurrency;
    return (
    <table className={`w-full text-left ${compactForPrint ? "text-[11px]" : "text-xs"}`}>
      <thead
        className={`border-b-2 border-slate-900 text-[10px] uppercase font-black tracking-wider ${
          compactForPrint ? "bg-white text-slate-950" : "bg-slate-100 text-slate-700 border-b border-slate-300"
        }`}
      >
        <tr>
          {!compactForPrint && (
            <th className="px-2.5 py-2 w-8 print:hidden">
              <input
                type="checkbox"
                checked={allDisplayedSelected}
                onChange={toggleSelectAllDisplayed}
                aria-label="Select all shown bank statement entries"
                title="Select all shown entries"
                className="h-3.5 w-3.5 accent-slate-900 cursor-pointer"
              />
            </th>
          )}
          <th className="px-2.5 py-2">{t("Date", "ቀን")}</th>
          {selectedBankId === "all" && <th className="px-2.5 py-2">{t("Bank Account", "የባንክ ሂሳብ")}</th>}
          <th className="px-2.5 py-2">{t("Type / Source", "ምንጭ")}</th>
          <th className="px-2.5 py-2">{t("Ref #", "መለያ")}</th>
          <th className="px-2.5 py-2">{t("Party / Description", "አካል / መግለጫ")}</th>
          <th className="px-2.5 py-2 text-right text-emerald-800">{t("In (+)", "ገቢ (+)")}</th>
          <th className="px-2.5 py-2 text-right text-rose-800">{t("Out (−)", "ወጪ (−)")}</th>
          <th className="px-2.5 py-2 text-right">{t("Balance", "ቀሪ ሂሳብ")}</th>
          {!compactForPrint && (
            <th className="px-2.5 py-2 text-right print:hidden">{t("Action", "ድርጊት")}</th>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200">
        {sortOrder === "asc" && !isRowFiltered && (
          <tr className="bg-slate-50/80 font-bold text-slate-700 print-keep-together">
            {!compactForPrint && <td className="px-2.5 py-2 print:hidden" />}
            <td className="px-2.5 py-2 font-mono">{dateRange.from ? formatDate(dateRange.from) : "Start"}</td>
            {selectedBankId === "all" && (
              <td className="px-2.5 py-2">
                {selectedBankSummary ? selectedBankSummary.label : t("All Bank Accounts", "ሁሉም የባንክ ሂሳቦች")}
              </td>
            )}
            <td className="px-2.5 py-2 uppercase text-[10px]">{t("Opening Balance", "መነሻ ቀሪ ሂሳብ")}</td>
            <td className="px-2.5 py-2 font-mono">—</td>
            <td className="px-2.5 py-2">{t("Balance brought forward", "ከቀድሞ የመጣ ቀሪ ሂሳብ")}</td>
            <td className="px-2.5 py-2 text-right font-mono">—</td>
            <td className="px-2.5 py-2 text-right font-mono">—</td>
            <td className="px-2.5 py-2 text-right font-mono font-black tabular-nums">
              {fmt(report.totalOpeningBalance)}
            </td>
            {!compactForPrint && <td className="px-2.5 py-2 print:hidden" />}
          </tr>
        )}

        {displayedEntries.map((entry) => {
          const isRowNegative = entry.running_balance < 0;
          const isChecked = selectedEntryIdSet.has(entry.id);
          return (
            <tr
              key={entry.id}
              className={`transition-colors print-keep-together ${
                isChecked && !compactForPrint
                  ? "bg-amber-50/70 hover:bg-amber-50"
                  : isRowNegative && !compactForPrint
                  ? "bg-rose-50/80 hover:bg-rose-100/80"
                  : "hover:bg-slate-50/90"
              }`}
            >
              {!compactForPrint && (
                <td className="px-2.5 py-2 print:hidden">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleEntrySelection(entry.id)}
                    aria-label={`Select ${entry.party} ${formatDate(entry.date)}`}
                    className="h-3.5 w-3.5 accent-slate-900 cursor-pointer"
                  />
                </td>
              )}
              <td className="px-2.5 py-2 font-mono whitespace-nowrap text-slate-800">
                {formatDate(entry.date)}
              </td>
              {selectedBankId === "all" && (
                <td className="px-2.5 py-2 whitespace-nowrap">
                  <span className="font-bold text-foreground">{entry.bank_label}</span>
                </td>
              )}
              <td className="px-2.5 py-2 whitespace-nowrap">
                <span
                  className={`font-bold text-[11px] ${
                    entry.direction === "in" ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {entry.source}
                </span>
              </td>
              <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                {entry.reference}
              </td>
              <td className="px-2.5 py-2">
                <div className="font-bold text-foreground">{entry.party}</div>
                {entry.description && (
                  <div className="text-[11px] text-muted-foreground">{entry.description}</div>
                )}
              </td>
              <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                {entry.in_amount > 0 ? `+${fmt(entry.in_amount)}` : "—"}
              </td>
              <td className="px-2.5 py-2 text-right font-mono font-bold text-rose-700 tabular-nums whitespace-nowrap">
                {entry.out_amount > 0 ? `−${fmt(entry.out_amount)}` : "—"}
              </td>
              <td
                className={`px-2.5 py-2 text-right font-mono font-black tabular-nums whitespace-nowrap ${
                  isRowNegative ? "text-rose-700" : "text-foreground"
                }`}
              >
                <div>{fmt(entry.running_balance)}</div>
                {isRowNegative && (
                  <span className="inline-block text-[9px] font-black uppercase tracking-wider text-rose-700">
                    {compactForPrint ? "(OOB)" : t("Out of Balance", "ከሂሳብ በላይ")}
                  </span>
                )}
              </td>
              {!compactForPrint && (
                <td className="px-2.5 py-2 text-right whitespace-nowrap print:hidden">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteEntry(entry)}
                    title="Remove this line from Bank Statement without changing paid status"
                    className="px-2 py-0.5 rounded border border-rose-300 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    Delete
                  </button>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
      <tfoot className="bg-slate-100 border-t-2 border-slate-900 font-black text-foreground print-keep-together">
        <tr>
          <td
            colSpan={(selectedBankId === "all" ? 5 : 4) + (compactForPrint ? 0 : 1)}
            className="px-2.5 py-2.5 uppercase tracking-wider text-[11px]"
          >
            {isRowFiltered
              ? `Filtered Totals (${displayedEntries.length} transactions)`
              : `Period Totals (${displayedEntries.length} transactions)`}
          </td>
          <td className="px-2.5 py-2.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
            +{fmt(isRowFiltered ? filteredTotals.totalIn : report.totalIn)}
          </td>
          <td className="px-2.5 py-2.5 text-right font-mono text-rose-700 tabular-nums whitespace-nowrap">
            −{fmt(isRowFiltered ? filteredTotals.totalOut : report.totalOut)}
          </td>
          <td
            className={`px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
              !isRowFiltered && report.totalClosingBalance < 0 ? "text-rose-700" : ""
            }`}
          >
            {isRowFiltered ? "—" : fmt(report.totalClosingBalance)}
          </td>
          {!compactForPrint && <td className="px-2.5 py-2.5 print:hidden" />}
        </tr>
      </tfoot>
    </table>
    );
  };

  const printableModal = printModalOpen ? (
    <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start justify-center p-3 sm:p-6 bg-black/60 print:bg-white print:p-0">
      <div className="print-modal-content glass-popup w-full max-w-5xl my-auto max-h-[92vh] flex flex-col bg-slate-100 text-slate-950 rounded border border-slate-400 overflow-hidden print:bg-white print:max-h-none print:border-none print:shadow-none print:w-full">
        {/* Modal Controls Bar */}
        <div className="p-3 sm:p-4 border-b border-slate-300 bg-white shrink-0 flex flex-wrap items-center justify-between gap-2 print:hidden no-print">
          <div>
            <h3 className="text-sm font-black uppercase text-slate-900 tracking-tight">
              {viewMode === "cash"
                ? t("Printable Cash Book Statement", "ሊታተም የሚችል የጥሬ ገንዘብ መግለጫ")
                : t("Printable Bank Account Statement", "ሊታተም የሚችል የባንክ መግለጫ")}
            </h3>
            <p className="text-xs text-slate-600 font-mono">
              {viewMode === "cash"
                ? "Cash on Hand"
                : selectedBankSummary
                ? selectedBankSummary.label
                : t("All Bank Accounts", "ሁሉም የባንክ ሂሳቦች")}{" "}
              · {datePeriodLabel}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              {t("Export CSV", "CSV አውርድ")}
            </button>
            <button
              type="button"
              onClick={() => {
                document.body.classList.add("modal-print-active");
                window.focus();
                window.print();
              }}
              className="px-3 py-1.5 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              {t("Print / Save PDF", "አትም / PDF አስቀምጥ")}
            </button>
            <button
              type="button"
              onClick={() => setPrintModalOpen(false)}
              className="px-2.5 py-1.5 rounded border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer whitespace-nowrap"
            >
              {t("Close", "ዝጋ")}
            </button>
          </div>
        </div>

        {/* Scrollable Printable Sheet */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 print:p-0 print:overflow-visible">
          <div
            id="printable-document-sheet"
            className="printable-document printable-flow p-4 sm:p-6 bg-white text-slate-950 border border-slate-900 space-y-4 print:space-y-3 print:m-0 print:border-none"
          >
            {/* Company & Statement Header */}
            <div className="border-b-2 border-slate-900 pb-3 space-y-1.5 print-keep-together">
              <div className="text-center space-y-0.5">
                {displayCompanyName && (
                  <h1 className="text-xl sm:text-2xl font-black text-slate-950 uppercase tracking-tight font-serif">
                    {displayCompanyName}
                  </h1>
                )}
                {(companyPhone || companyAddress) && (
                  <p className="text-xs sm:text-sm text-slate-900 font-bold">
                    {[companyPhone ? `${t("Tel", "ስልክ")}: ${companyPhone}` : "", companyAddress]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                {companyTin && (
                  <p className="text-xs font-mono font-bold text-slate-900">
                    {t("TIN", "የግ.ከ.መ.ቁ")}: {companyTin}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2 border-t border-slate-400">
                <div>
                  <p className="text-sm font-black uppercase tracking-wider text-slate-950">
                    {viewMode === "cash"
                      ? t("CASH BOOK STATEMENT (IN / OUT / ON HAND)", "የጥሬ ገንዘብ መግለጫ (ገቢ / ወጪ / ቀሪ)")
                      : t("BANK ACCOUNT STATEMENT (IN / OUT / BALANCE)", "የባንክ ሂሳብ መግለጫ (ገቢ / ወጪ / ቀሪ)")}
                  </p>
                  <p className="text-xs font-bold text-slate-800">
                    {viewMode === "cash"
                      ? "Factory Cash Drawer / Safe"
                      : selectedBankSummary
                      ? selectedBankSummary.label
                      : t("All Bank Accounts", "ሁሉም የባንክ ሂሳቦች")}
                    {directionFilter !== "all"
                      ? ` · ${directionFilter === "in" ? t("Money In Only", "ገቢ ብቻ") : t("Money Out Only", "ወጪ ብቻ")}`
                      : ""}
                  </p>
                </div>
                <div className="text-right text-xs font-mono">
                  <p className="font-bold text-slate-900">{datePeriodLabel}</p>
                  <p className="text-[11px] text-slate-700">
                    {t("Printed", "የታተመበት")}: {formatGregorianDateWithDay(todayISO())} (EC: {formatDateWithDay(todayISO())})
                  </p>
                </div>
              </div>
            </div>

            {/* Totals Strip */}
            <div className="grid grid-cols-4 gap-2 text-xs border border-slate-900 p-2.5 print-keep-together">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-600 block">
                  {t("Opening Balance", "መነሻ ቀሪ")}
                </span>
                <span className="font-mono font-black text-slate-950 tabular-nums">
                  {formatExactCurrency(
                    viewMode === "cash" ? cashReport.periodOpeningBalance : report.totalOpeningBalance
                  )}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-600 block">
                  {t("Total In (+)", "አጠቃላይ ገቢ (+)")}
                </span>
                <span className="font-mono font-black text-slate-950 tabular-nums">
                  +{formatExactCurrency(
                    viewMode === "cash"
                      ? isRowFiltered
                        ? cashFilteredTotals.totalIn
                        : cashReport.totalIn
                      : isRowFiltered
                      ? filteredTotals.totalIn
                      : report.totalIn
                  )}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-600 block">
                  {t("Total Out (−)", "አጠቃላይ ወጪ (−)")}
                </span>
                <span className="font-mono font-black text-slate-950 tabular-nums">
                  −{formatExactCurrency(
                    viewMode === "cash"
                      ? isRowFiltered
                        ? cashFilteredTotals.totalOut
                        : cashReport.totalOut
                      : isRowFiltered
                      ? filteredTotals.totalOut
                      : report.totalOut
                  )}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-600 block">
                  {t("Closing Balance", "የመጨረሻ ቀሪ")}
                </span>
                <span className="font-mono font-black text-slate-950 tabular-nums">
                  {isRowFiltered
                    ? "—"
                    : formatExactCurrency(
                        viewMode === "cash" ? cashReport.closingBalance : report.totalClosingBalance
                      )}
                </span>
              </div>
            </div>

            {/* Per-Bank Account Breakdown when showing all banks */}
            {viewMode === "banks" && report.summaries.length > 1 && selectedBankId === "all" && (
              <div className="border border-slate-900 print-keep-together">
                <div className="px-2.5 py-1.5 border-b border-slate-900 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-800">
                  {t("Account Summary Breakdown", "የእያንዳንዱ ባንክ ማጠቃለያ")}
                </div>
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-400 text-[10px] uppercase font-bold text-slate-700">
                    <tr>
                      <th className="px-2.5 py-1.5">{t("Bank Account", "የባንክ ሂሳብ")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("Txns", "ብዛት")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("Opening", "መነሻ")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("In (+)", "ገቢ (+)")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("Out (−)", "ወጪ (−)")}</th>
                      <th className="px-2.5 py-1.5 text-right">{t("Balance", "ቀሪ")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {report.summaries.map((bank) => (
                      <tr key={bank.bank_id}>
                        <td className="px-2.5 py-1.5 font-bold text-slate-950">{bank.label}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">{bank.tx_count}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                          {formatExactCurrency(bank.period_opening_balance)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                          +{formatExactCurrency(bank.total_in)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                          −{formatExactCurrency(bank.total_out)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono font-black tabular-nums">
                          {formatExactCurrency(bank.closing_balance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Full Transactions Table */}
            <div className="border border-slate-900">
              {viewMode === "cash" ? (
                displayedCashEntries.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-600 font-semibold">
                    {t("No cash transactions found for the selected period and filters.", "በተመረጠው ቀን እና ማጣሪያ ምንም የጥሬ ገንዘብ ግብይት አልተገኘም።")}
                  </div>
                ) : (
                  renderCashLedgerTable(true)
                )
              ) : displayedEntries.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-600 font-semibold">
                  {t("No bank transactions found for the selected period and filters.", "በተመረጠው ቀን እና ማጣሪያ ምንም የባንክ ግብይት አልተገኘም።")}
                </div>
              ) : (
                renderLedgerTable(true)
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header + Actions */}
      <div className="app-card p-4 bg-white border border-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div className="space-y-2">
          <h2 className="text-lg font-black text-foreground tracking-tight">
            {viewMode === "cash"
              ? t("Cash Book", "የጥሬ ገንዘብ መዝገብ")
              : t("Bank Statement", "የባንክ መግለጫ")}
          </h2>
          <div className="inline-flex rounded border border-slate-300 bg-slate-100 p-0.5 gap-1">
            <button
              type="button"
              onClick={() => setViewMode("banks")}
              className={`px-3 py-1 rounded text-xs font-bold cursor-pointer transition ${
                viewMode === "banks"
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-white"
              }`}
            >
              Bank Accounts ({bankAccounts.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cash")}
              className={`px-3 py-1 rounded text-xs font-bold cursor-pointer transition ${
                viewMode === "cash"
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-white"
              }`}
            >
              Cash Book &amp; Transfers ({formatCurrency(cashReport.closingBalance)})
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/reports"
            className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-foreground transition whitespace-nowrap"
          >
            {t("← Financial Reports", "← የፋይናንስ ሪፖርቶች")}
          </Link>
          <Link
            to="/settings"
            className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-foreground transition whitespace-nowrap"
          >
            {t("Manage Banks & Cash in Settings", "ቅንብሮች")}
          </Link>
          <Button
            type="button"
            variant="outline"
            onClick={() => openDepositModal()}
            className="border-emerald-600 text-emerald-800 hover:bg-emerald-50 font-bold"
          >
            + Deposit to Account
          </Button>
          <Button type="button" variant="outline" onClick={openTransferModal}>
            + Transfer Money
          </Button>
          <Button type="button" onClick={handleOpenAndPrint}>
            {t("Print Statement", "መግለጫ አትም")}
          </Button>
        </div>
      </div>

      {/* Empty Bank Accounts Notice */}
      {viewMode === "banks" && bankAccounts.length === 0 && (
        <div className="app-card p-3 bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <p className="text-xs font-bold text-amber-950">No bank accounts added in Settings.</p>
          <Link
            to="/settings"
            className="px-3 py-1 rounded bg-slate-900 text-white text-xs font-bold shrink-0"
          >
            Settings →
          </Link>
        </div>
      )}

      {/* Cash Out of Balance Banner */}
      {viewMode === "cash" && (cashReport.isOutOfBalance || cashReport.hasNegativeRunningBalance) && (
        <div className="app-card p-3 border bg-rose-50 border-rose-400 text-rose-950 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider">
              Cash Out of Balance
            </span>
            <p className="text-xs font-black text-rose-950">
              {cashReport.isOutOfBalance
                ? `${formatCurrency(cashReport.closingBalance)}`
                : `Lowest: ${formatCurrency(cashReport.minRunningBalance)}`}
            </p>
          </div>
        </div>
      )}

      {/* Out of Balance Alert Banner (Bank Mode) */}
      {viewMode === "banks" && (outOfBalanceBanks.length > 0 || dippedNegativeBanks.length > 0) && (
        <div
          className={`app-card p-3 border space-y-2 print:hidden ${
            outOfBalanceBanks.length > 0
              ? "bg-rose-50 border-rose-400 text-rose-950"
              : "bg-amber-50 border-amber-300 text-amber-950"
          }`}
        >
          {outOfBalanceBanks.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider">
                    {t("Out of Balance", "ከሂሳብ በላይ")}
                  </span>
                  <p className="text-xs font-black text-rose-950">
                    {outOfBalanceBanks.length} {outOfBalanceBanks.length === 1 ? "account" : "accounts"} negative
                  </p>
                </div>
                {selectedBankId !== "all" && (
                  <button
                    type="button"
                    onClick={() => setSelectedBankId("all")}
                    className="text-[11px] font-bold underline text-rose-800 hover:text-rose-950 cursor-pointer"
                  >
                    {t("Show All", "ሁሉንም አሳይ")}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {outOfBalanceBanks.map((bank) => (
                  <button
                    key={bank.bank_id}
                    type="button"
                    onClick={() => setSelectedBankId(bank.bank_id)}
                    className={`px-2.5 py-1 rounded border text-left text-xs transition cursor-pointer ${
                      selectedBankId === bank.bank_id
                        ? "bg-rose-700 text-white border-rose-800"
                        : "bg-white text-rose-950 border-rose-300 hover:bg-rose-100"
                    }`}
                  >
                    <span className="font-black">{bank.label}</span>
                    <span className="mx-1.5 opacity-60">·</span>
                    <span className="font-mono font-black">
                      {formatCurrency(bank.closing_balance)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {dippedNegativeBanks.length > 0 && (
            <div className="text-xs text-amber-950 flex flex-wrap items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-black uppercase">
                {t("Dipped < 0", "ወደ <0 ወርዷል")}
              </span>
              <span>
                {dippedNegativeBanks
                  .map((b) => `${b.label} (${formatCurrency(b.min_running_balance)})`)
                  .join(", ")}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Bank Account Summary Cards */}
      {viewMode === "banks" && report.summaries.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 print:grid-cols-3">
          {report.summaries.map((bank) => {
            const isSelected = selectedBankId === bank.bank_id;
            const isOutOfBalance = bank.is_out_of_balance;
            const dippedNegative = !isOutOfBalance && bank.has_negative_running_balance;
            return (
              <div
                key={bank.bank_id}
                role="button"
                tabIndex={0}
                onClick={() =>
                  setSelectedBankId((prev) => (prev === bank.bank_id ? "all" : bank.bank_id))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedBankId((prev) => (prev === bank.bank_id ? "all" : bank.bank_id));
                  }
                }}
                className={`text-left app-card p-4 transition cursor-pointer border ${
                  isOutOfBalance
                    ? isSelected
                      ? "border-rose-700 bg-rose-50 ring-2 ring-rose-700"
                      : "border-rose-400 bg-rose-50/60 hover:border-rose-600"
                    : isSelected
                    ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                    : "border-slate-300 bg-white hover:border-slate-400"
                }`}
              >
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs font-black text-foreground truncate">{bank.bank_name}</p>
                      {isOutOfBalance && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider shrink-0">
                          {t("Out of Balance", "ከሂሳብ በላይ")}
                        </span>
                      )}
                      {dippedNegative && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[9px] font-black uppercase tracking-wider shrink-0">
                          {t("Dipped < 0", "ወደ <0 ወርዷል")}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground truncate">
                      {bank.account_number || (bank.is_unassigned ? "Unassigned" : "—")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {bank.is_unassigned ? (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openTransferFromUnassignedModal(bank.closing_balance);
                          }}
                          className="px-2 py-0.5 rounded border border-amber-600 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[10px] font-bold cursor-pointer print:hidden"
                          title="Transfer funds to a bank account"
                        >
                          Transfer to Bank
                        </button>
                        {unassignedEntryIds.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingBulkDelete({
                                ids: unassignedEntryIds,
                                label: `all ${unassignedEntryIds.length} unassigned bank statement ${
                                  unassignedEntryIds.length === 1 ? "entry" : "entries"
                                }`,
                              });
                            }}
                            className="px-2 py-0.5 rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold cursor-pointer print:hidden"
                            title="Delete unassigned entries from Bank Statement"
                          >
                            Delete
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDepositModal(bank.label);
                        }}
                        className="px-2 py-0.5 rounded border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold cursor-pointer print:hidden"
                        title={`Deposit money into ${bank.label}`}
                      >
                        + Deposit
                      </button>
                    )}
                    <span className="text-[10px] font-mono font-bold text-slate-600">
                      {bank.tx_count} tx
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-2.5 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                      {t("Opening", "መነሻ")}
                    </span>
                    <span className="font-mono font-bold text-slate-700 tabular-nums">
                      {formatCurrency(bank.period_opening_balance)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                      {t("Balance", "ቀሪ ሂሳብ")}
                    </span>
                    <span
                      className={`font-mono font-black tabular-nums ${
                        bank.closing_balance >= 0 ? "text-slate-950" : "text-rose-700"
                      }`}
                    >
                      {formatCurrency(bank.closing_balance)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-emerald-700 block">
                      {t("In (+)", "ገቢ (+)")}
                    </span>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      +{formatCurrency(bank.total_in)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-rose-700 block">
                      {t("Out (−)", "ወጪ (−)")}
                    </span>
                    <span className="font-mono font-bold text-rose-700 tabular-nums">
                      −{formatCurrency(bank.total_out)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Consolidated Period Totals Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 print:grid-cols-4">
        <div className="app-card p-3.5 bg-white border border-slate-300">
          <span className="text-[10px] uppercase font-bold text-muted-foreground">
            {viewMode === "cash" ? t("Cash Opening Balance", "የጥሬ ገንዘብ መነሻ") : t("Opening Balance", "የመጀመሪያ ቀሪ ሂሳብ")}
          </span>
          <p className="text-lg font-mono font-black text-foreground tabular-nums mt-0.5">
            {formatCurrency(viewMode === "cash" ? cashReport.periodOpeningBalance : report.totalOpeningBalance)}
          </p>
        </div>
        <div className="app-card p-3.5 bg-emerald-50/70 border border-emerald-200">
          <span className="text-[10px] uppercase font-bold text-emerald-800">
            {t("Total In (+)", "አጠቃላይ ገቢ (+)")}
          </span>
          <p className="text-lg font-mono font-black text-emerald-700 tabular-nums mt-0.5">
            +{formatCurrency(viewMode === "cash" ? cashReport.totalIn : report.totalIn)}
          </p>
        </div>
        <div className="app-card p-3.5 bg-rose-50/70 border border-rose-200">
          <span className="text-[10px] uppercase font-bold text-rose-800">
            {t("Total Out (−)", "አጠቃላይ ወጪ (−)")}
          </span>
          <p className="text-lg font-mono font-black text-rose-700 tabular-nums mt-0.5">
            −{formatCurrency(viewMode === "cash" ? cashReport.totalOut : report.totalOut)}
          </p>
        </div>
        <div
          className={`app-card p-3.5 text-white border ${
            (viewMode === "cash" ? cashReport.closingBalance : report.totalClosingBalance) < 0
              ? "bg-rose-900 border-rose-900"
              : "bg-slate-900 border-slate-900"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase font-bold text-slate-200">
              {viewMode === "cash" ? t("Cash On Hand", "ያለ ጥሬ ገንዘብ ቀሪ") : t("Closing Balance", "የመጨረሻ ቀሪ ሂሳብ")}
            </span>
            {(viewMode === "cash" ? cashReport.closingBalance : report.totalClosingBalance) < 0 && (
              <span className="px-1.5 py-0.5 rounded bg-white text-rose-900 text-[9px] font-black uppercase">
                {t("Out of Balance", "ከሂሳብ በላይ")}
              </span>
            )}
          </div>
          <p className="text-lg font-mono font-black tabular-nums mt-0.5">
            {formatCurrency(viewMode === "cash" ? cashReport.closingBalance : report.totalClosingBalance)}
          </p>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="app-card p-3 bg-white border border-slate-300 space-y-2.5 print:hidden">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search statement: party, ref #, account, note...", "መግለጫ ይፈልጉ...")}
            className="app-input h-9 text-xs flex-1 min-w-[200px]"
          />
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            {viewMode === "banks" && (
              <select
                value={selectedBankId}
                onChange={(e) => setSelectedBankId(e.target.value)}
                aria-label="Account"
                className="app-input h-9 text-xs font-bold w-full sm:w-44"
              >
                <option value="all">All Accounts ({report.summaries.length})</option>
                {report.summaries.map((s) => (
                  <option key={s.bank_id} value={s.bank_id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
            <select
              value={directionFilter}
              onChange={(e) => setDirectionFilter(e.target.value as "all" | "in" | "out")}
              aria-label="Direction"
              className="app-input h-9 text-xs font-bold w-[calc(50%-0.25rem)] sm:w-32"
            >
              <option value="all">In &amp; Out</option>
              <option value="in">In (+)</option>
              <option value="out">Out (−)</option>
            </select>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
              aria-label="Sort"
              className="app-input h-9 text-xs font-bold w-[calc(50%-0.25rem)] sm:w-36"
            >
              <option value="asc">Oldest → Newest</option>
              <option value="desc">Newest → Oldest</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "week", label: t("Week", "ሳምንት") },
                { id: "month", label: t("Month", "ወር") },
                { id: "year", label: t("Year", "ዓመት") },
                { id: "all", label: t("All", "ሁሉም") },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPreset(item.id)}
                className={`px-2.5 py-1 text-[11px] font-bold rounded transition cursor-pointer ${
                  preset === item.id
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">
                {t("From", "ከ")}
              </span>
              <EthiopianDateInput
                compact
                value={dateRange.from}
                onChange={(d) => {
                  setPreset("all");
                  setDateRange((prev) => ({ ...prev, from: d }));
                }}
              />
            </div>
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">
                {t("To", "እስከ")}
              </span>
              <EthiopianDateInput
                compact
                value={dateRange.to}
                onChange={(d) => {
                  setPreset("all");
                  setDateRange((prev) => ({ ...prev, to: d }));
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Recorded Deposits & Internal Transfers List */}
      {(() => {
        const visibleRecords = [...internalTransfers]
          .filter((tr) => {
            if (viewMode === "cash") {
              return (
                tr.from_account.toLowerCase() === "cash" ||
                tr.to_account.toLowerCase() === "cash"
              );
            }
            if (selectedBankId !== "all") {
              if (selectedBankId === UNASSIGNED_TRANSFER_BANK_ID) {
                return (
                  isUnassignedTransferAccount(tr.to_account) ||
                  isUnassignedTransferAccount(tr.from_account)
                );
              }
              const fromMatched = matchPaymentMethodToBankAccount(tr.from_account, bankAccounts);
              const toMatched = matchPaymentMethodToBankAccount(tr.to_account, bankAccounts);
              return fromMatched?.id === selectedBankId || toMatched?.id === selectedBankId;
            }
            return true;
          })
          .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

        if (visibleRecords.length === 0) return null;

        return (
          <div className="app-card bg-white border border-slate-300 overflow-hidden print:hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                Recorded Deposits &amp; Internal Transfers ({visibleRecords.length})
              </h3>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => openDepositModal()}
                  className="text-xs font-bold text-emerald-800 underline cursor-pointer"
                >
                  + Deposit to Account
                </button>
                <button
                  type="button"
                  onClick={openTransferModal}
                  className="text-xs font-bold text-slate-900 underline cursor-pointer"
                >
                  + New Transfer
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase font-bold text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">From / Source</th>
                    <th className="px-3 py-2">To Account</th>
                    <th className="px-3 py-2">Ref # / Notes</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {visibleRecords.map((tr) => {
                    const isDeposit =
                      tr.entry_type === "deposit" || isExternalDepositSource(tr.from_account);
                    const isUnassignedTarget = isUnassignedTransferAccount(tr.to_account);
                    return (
                      <tr key={tr.id} className={`hover:bg-slate-50 ${isUnassignedTarget ? "bg-amber-50/40" : ""}`}>
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDate(tr.date)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              isDeposit
                                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                : "bg-slate-100 text-slate-800 border-slate-300"
                            }`}
                          >
                            {isDeposit ? "Deposit" : "Transfer"}
                          </span>
                        </td>
                        <td className={`px-3 py-2 font-bold ${isDeposit ? "text-slate-700" : "text-rose-700"}`}>
                          {tr.from_account}
                        </td>
                        <td className="px-3 py-2 font-bold text-emerald-700">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{tr.to_account}</span>
                            {isUnassignedTarget && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black uppercase">
                                Pending Assignment
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {[tr.reference_no, tr.notes].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-black tabular-nums">
                          {formatCurrency(tr.amount)}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {isUnassignedTarget && (
                              <button
                                type="button"
                                onClick={() => openAssignTransferModal(tr)}
                                className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Assign Bank
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setPendingDeleteTransfer({ id: tr.id, amount: tr.amount })}
                              className="px-2 py-0.5 rounded border border-slate-300 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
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
          </div>
        );
      })()}

      {/* Hidden / Removed Bank Statement Entries Restore Bar */}
      {viewMode === "banks" && hiddenBankStatementIds.length > 0 && (
        <div className="app-card bg-slate-50 border border-slate-300 overflow-hidden print:hidden">
          <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold text-slate-800">
              {hiddenBankStatementIds.length} removed from Bank Statement
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowHiddenEntries((prev) => !prev)}
                className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-800 cursor-pointer"
              >
                {showHiddenEntries ? "Hide Removed List" : `View / Restore (${hiddenBankStatementIds.length})`}
              </button>
              <button
                type="button"
                onClick={restoreAllBankStatementEntries}
                className="px-2.5 py-1 rounded border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 cursor-pointer"
              >
                Restore All
              </button>
            </div>
          </div>
          {showHiddenEntries && (
            <div className="border-t border-slate-200 bg-white divide-y divide-slate-200 text-xs">
              {hiddenEntriesList.map(({ id, entry }) => (
                <div key={id} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    {entry ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-slate-700">{formatDate(entry.date)}</span>
                        <span
                          className={`font-bold ${
                            entry.direction === "in" ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {entry.direction === "in" ? "IN +" : "OUT −"}
                          {formatCurrency(entry.in_amount || entry.out_amount)}
                        </span>
                        <span className="font-bold text-foreground">{entry.party}</span>
                        <span className="text-muted-foreground">
                          ({entry.source} · {entry.bank_label})
                        </span>
                      </div>
                    ) : (
                      <span className="font-mono text-muted-foreground">{id}</span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => restoreBankStatementEntry(id)}
                    className="px-2 py-0.5 rounded border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-foreground cursor-pointer"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Statement Ledger Table */}
      <div className="app-card bg-white border border-slate-300 overflow-hidden print:overflow-visible print:border-slate-900">
        {viewMode === "banks" && displayedEntries.length > 0 && (
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-black uppercase tracking-wider text-foreground">
                Bank Statement Ledger ({displayedEntries.length})
              </span>
              {selectedInView.length > 0 && (
                <>
                  <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[11px]">
                    {selectedInView.length} selected
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedEntryIds((prev) =>
                        prev.filter((id) => !displayedEntryIdSet.has(id))
                      )
                    }
                    className="text-[11px] font-bold text-slate-600 underline hover:text-slate-900 cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedInView.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPendingBulkDelete({
                      ids: selectedInView,
                      label: `${selectedInView.length} selected ${
                        selectedInView.length === 1 ? "entry" : "entries"
                      }`,
                    })
                  }
                  className="px-2.5 py-1 rounded border border-rose-500 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-bold cursor-pointer"
                >
                  Delete Selected ({selectedInView.length})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setPendingBulkDelete({
                    ids: displayedEntries.map((e) => e.id),
                    label: `all ${displayedEntries.length} shown ${
                      displayedEntries.length === 1 ? "entry" : "entries"
                    }`,
                  })
                }
                title="Remove all shown In/Out entries from Bank Statement without changing paid status"
                className="px-2.5 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer"
              >
                All-in-One Delete ({displayedEntries.length})
              </button>
            </div>
          </div>
        )}
        {viewMode === "cash" ? (
          displayedCashEntries.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No Cash Transactions Found"
                description="No cash receipts, cash expenses, or cash-bank transfers match the selected date range and filters."
              />
            </div>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">{renderCashLedgerTable(false)}</div>
          )
        ) : displayedEntries.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No Bank Transactions Found"
              description="No bank transfer deposits or payments match the selected bank account, date range, and filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto print:overflow-visible">{renderLedgerTable(false)}</div>
        )}
      </div>

      {/* Record Internal Transfer Modal */}
      {transferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 print:hidden">
          <div className="glass-popup w-full max-w-md bg-white rounded border border-slate-400 p-5 space-y-4 text-foreground">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
              <h3 className="text-sm font-black uppercase">Record Internal Transfer</h3>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="px-2 py-0.5 rounded border border-slate-300 text-xs font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveTransfer} className="space-y-3 text-xs">
              <div>
                <label className="app-label">Transfer Date *</label>
                <EthiopianDateInput value={transferDate} onChange={setTransferDate} compact />
              </div>

              <div>
                <label className="app-label">From Account (Out) *</label>
                <select
                  value={transferFrom}
                  onChange={(e) => setTransferFrom(e.target.value)}
                  className="app-input font-bold"
                >
                  {transferFromOptions.map((opt) => (
                    <option key={`from-${opt.value}`} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="app-label">To Account (In) *</label>
                <select
                  value={transferTo}
                  onChange={(e) => setTransferTo(e.target.value)}
                  className="app-input font-bold"
                >
                  <option value="">-- Select Destination Account --</option>
                  {transferAccountOptions.map((opt) => (
                    <option key={`to-${opt.value}`} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  <option value={PENDING_UNASSIGNED_TRANSFER_LABEL}>
                    Unassigned Transfer (Assign Bank Account Later)
                  </option>
                </select>
                {isUnassignedTransferAccount(transferTo) && (
                  <p className="mt-1 text-[11px] text-amber-800 font-semibold">
                    Deducted from source now and held under Unassigned / Pending until you assign a bank account later.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Amount (ETB) *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    placeholder="e.g. 50000"
                    className="app-input font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Slip / Ref #</label>
                  <input
                    type="text"
                    value={transferRefNo}
                    onChange={(e) => setTransferRefNo(e.target.value)}
                    placeholder="Deposit slip / TT #"
                    className="app-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Notes</label>
                <input
                  type="text"
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  placeholder="Cash deposited to CBE / Petty cash withdrawal..."
                  className="app-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTransferModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" className="font-bold">
                  Save Transfer
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deposit to Account Modal */}
      {depositModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 print:hidden">
          <div className="glass-popup w-full max-w-md bg-white rounded border border-slate-400 p-5 space-y-4 text-foreground">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
              <h3 className="text-sm font-black uppercase">Deposit to Account</h3>
              <button
                type="button"
                onClick={() => setDepositModalOpen(false)}
                className="px-2 py-0.5 rounded border border-slate-300 text-xs font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveDeposit} className="space-y-3 text-xs">
              <div>
                <label className="app-label">Deposit Date *</label>
                <EthiopianDateInput value={depositDate} onChange={setDepositDate} compact />
              </div>

              <div>
                <label className="app-label">Deposit Into Account (In) *</label>
                <select
                  required
                  value={depositAccount}
                  onChange={(e) => setDepositAccount(e.target.value)}
                  className="app-input font-bold"
                >
                  <option value="">-- Select Account --</option>
                  {transferAccountOptions.map((opt) => (
                    <option key={`dep-to-${opt.value}`} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  <option value={PENDING_UNASSIGNED_TRANSFER_LABEL}>
                    Unassigned Transfer (Assign Bank Account Later)
                  </option>
                </select>
              </div>

              <div>
                <label className="app-label">Source of Funds *</label>
                <select
                  value={depositSourceMode}
                  onChange={(e) =>
                    setDepositSourceMode(e.target.value as "external" | "cash" | "bank")
                  }
                  className="app-input font-bold"
                >
                  <option value="external">
                    Owner / External Deposit (New Funds — No deduction from Cash/Banks)
                  </option>
                  {depositAccount.toLowerCase() !== "cash" && (
                    <option value="cash">
                      From Cash on Hand (Moves Cash Drawer → Bank · Bal: {formatCurrency(cashReport.closingBalance)})
                    </option>
                  )}
                  {bankAccounts.filter((b) => formatBankAccountLabel(b) !== depositAccount).length > 0 && (
                    <option value="bank">From Another Bank Account</option>
                  )}
                </select>
              </div>

              {depositSourceMode === "external" && (
                <div>
                  <label className="app-label">Depositor / Funding Source (Optional)</label>
                  <input
                    type="text"
                    value={depositDepositorName}
                    onChange={(e) => setDepositDepositorName(e.target.value)}
                    placeholder="e.g. Owner Capital, Director Deposit..."
                    className="app-input"
                  />
                </div>
              )}

              {depositSourceMode === "bank" && (
                <div>
                  <label className="app-label">From Bank Account *</label>
                  <select
                    required
                    value={depositFromBank}
                    onChange={(e) => setDepositFromBank(e.target.value)}
                    className="app-input font-bold"
                  >
                    <option value="">-- Select Source Bank --</option>
                    {transferFromOptions
                      .filter(
                        (opt) =>
                          opt.value !== "Cash" &&
                          opt.value.toLowerCase() !== depositAccount.toLowerCase()
                      )
                      .map((opt) => (
                        <option key={`dep-from-${opt.value}`} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Deposit Amount (ETB) *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    placeholder="e.g. 50000"
                    className="app-input font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">Slip / Ref #</label>
                  <input
                    type="text"
                    value={depositRefNo}
                    onChange={(e) => setDepositRefNo(e.target.value)}
                    placeholder="Deposit slip / TT #"
                    className="app-input font-mono"
                  />
                </div>
              </div>

              {depositAccount && Number(depositAmount) > 0 && (
                <div className="px-3 py-2 rounded border border-emerald-300 bg-emerald-50 text-emerald-900 flex items-center justify-between">
                  <span className="font-bold">Balance After Deposit:</span>
                  <span className="font-mono font-black tabular-nums">
                    {(() => {
                      const currentBal =
                        depositAccount.toLowerCase() === "cash"
                          ? cashReport.closingBalance
                          : report.summaries.find((s) => s.label === depositAccount)
                              ?.closing_balance ?? 0;
                      return formatCurrency(currentBal + (Number(depositAmount) || 0));
                    })()}
                  </span>
                </div>
              )}

              <div>
                <label className="app-label">Notes</label>
                <input
                  type="text"
                  value={depositNotes}
                  onChange={(e) => setDepositNotes(e.target.value)}
                  placeholder="e.g. Owner capital injection / Cash deposited at branch..."
                  className="app-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDepositModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold">
                  Save Deposit
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Unassigned Transfer to Bank Account Modal */}
      {assigningTransfer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 print:hidden">
          <div className="glass-popup w-full max-w-md bg-white rounded border border-slate-400 p-5 space-y-4 text-foreground">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-black uppercase">Assign Unassigned Transfer</h3>
                <p className="text-[11px] text-muted-foreground">
                  Move {formatCurrency(assigningTransfer.amount)} from {assigningTransfer.from_account} to a bank account
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setAssigningTransfer(null)}
                className="px-2 py-0.5 rounded border border-slate-300 text-xs font-bold hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveAssignTransfer} className="space-y-3 text-xs">
              <div>
                <label className="app-label">Destination Account *</label>
                <select
                  required
                  value={assignBankTarget}
                  onChange={(e) => setAssignBankTarget(e.target.value)}
                  className="app-input font-bold"
                >
                  <option value="">-- Select Bank Account --</option>
                  {transferAccountOptions
                    .filter(
                      (opt) =>
                        opt.value.toLowerCase() !== assigningTransfer.from_account.toLowerCase()
                    )
                    .map((opt) => (
                      <option key={`assign-${opt.value}`} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="app-label">Deposit / Assignment Date *</label>
                <EthiopianDateInput value={assignDate} onChange={setAssignDate} compact />
              </div>

              <div>
                <label className="app-label">Slip / Ref #</label>
                <input
                  type="text"
                  value={assignRefNo}
                  onChange={(e) => setAssignRefNo(e.target.value)}
                  placeholder="Deposit slip / TT #"
                  className="app-input font-mono"
                />
              </div>

              <div>
                <label className="app-label">Notes</label>
                <input
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="Bank deposit note..."
                  className="app-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAssigningTransfer(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" className="bg-amber-600 hover:bg-amber-700 text-white font-bold">
                  Assign to Account
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteEntry)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteEntry(null);
        }}
        title="Delete Bank Statement Entry?"
        description={
          pendingDeleteEntry
            ? `Remove ${pendingDeleteEntry.party} (${formatCurrency(
                pendingDeleteEntry.in_amount || pendingDeleteEntry.out_amount
              )})? Paid status on linked records stays unchanged.`
            : ""
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => {
          if (!pendingDeleteEntry) return;
          hideBankStatementEntry(
            pendingDeleteEntry.id,
            `${pendingDeleteEntry.source}: ${pendingDeleteEntry.party} (${formatCurrency(
              pendingDeleteEntry.in_amount || pendingDeleteEntry.out_amount
            )})`
          );
          setSelectedEntryIds((prev) => prev.filter((id) => id !== pendingDeleteEntry.id));
          setPendingDeleteEntry(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingBulkDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingBulkDelete(null);
        }}
        title="Delete Bank Statement Entries?"
        description={
          pendingBulkDelete
            ? `Remove ${pendingBulkDelete.label}? Paid status stays unchanged.`
            : ""
        }
        confirmLabel="Delete All"
        variant="destructive"
        onConfirm={() => {
          if (!pendingBulkDelete) return;
          hideBankStatementEntriesBulk(pendingBulkDelete.ids, pendingBulkDelete.label);
          const removedSet = new Set(pendingBulkDelete.ids);
          setSelectedEntryIds((prev) => prev.filter((id) => !removedSet.has(id)));
          setPendingBulkDelete(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteTransfer)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteTransfer(null);
        }}
        title="Delete Internal Transfer?"
        description={
          pendingDeleteTransfer
            ? `Permanently remove internal bank transfer of ${formatCurrency(pendingDeleteTransfer.amount)}?`
            : ""
        }
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => {
          if (!pendingDeleteTransfer) return;
          deleteInternalTransfer(pendingDeleteTransfer.id);
          setPendingDeleteTransfer(null);
        }}
      />

      {printableModal && typeof document !== "undefined"
        ? createPortal(printableModal, document.body)
        : printableModal}
    </div>
  );
}
