import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import {
  formatCurrency,
  formatNumber,
  formatDateWithDay,
  formatGregorianDateWithDay,
  getSequentialInvoiceBatch,
  getNextCustomerInvoiceNumber,
  toGdnDocumentNumber,
} from "../../lib/format";
import { amountInEnglishWords } from "../../lib/amountInWords";
import { normalizeLegacyHcbDescription, getCompanyPrintDetails } from "../../lib/constants";

export interface DeliveryInvoiceLineItem {
  hcbTypeCode?: string;
  hcbTypeName?: string;
  hcbDescription?: string;
  machineCode?: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
}

export interface DeliveryInvoiceTypeProgress {
  hcbTypeCode: string;
  dispatchedQty: number;
  orderTotalQty: number;
  remainingQty: number;
}

export interface DeliveryInvoiceData {
  invoiceNo?: string;
  fsNo?: string;
  orderNumber?: string;
  tripNumber?: number;
  date: string;
  customerName: string;
  customerPhone?: string;
  customerTin?: string;
  deliveryLocation?: string;
  hcbTypeCode?: string;
  hcbTypeName?: string;
  hcbDescription?: string;
  quantity: number;
  unitPrice?: number;
  totalPrice?: number;
  items?: DeliveryInvoiceLineItem[];
  remainingQty?: number;
  orderTotalQty?: number;
  orderProgressByType?: DeliveryInvoiceTypeProgress[];
  truckPlate?: string;
  driverName?: string;
  dispatcherName?: string;
  loadedFrom?: string;
  notes?: string;
  isBlankTemplate?: boolean;
  withVat?: boolean;
  withWht?: boolean;
  whtAmount?: number;
  grossTotal?: number;
}

export function createBlankDirectSaleTemplate(
  customer?: { name?: string; phone?: string; tin?: string; address?: string },
  invoiceNo?: string
): DeliveryInvoiceData {
  return {
    isBlankTemplate: true,
    invoiceNo: invoiceNo?.trim() || "",
    date: "",
    customerName: customer?.name?.trim() || "",
    customerPhone: customer?.phone?.trim() || "",
    customerTin: customer?.tin?.trim() || "",
    deliveryLocation: customer?.address?.trim() || "",
    quantity: 0,
  };
}

interface DeliveryInvoiceModalProps {
  data: DeliveryInvoiceData;
  onClose: () => void;
}

const THREE_COPY_LABELS = [
  "ORIGINAL — CUSTOMER COPY",
  "1ST COPY — ACCOUNTS COPY",
  "2ND COPY — PAD",
] as const;

const TWO_COPY_LABELS = [
  "ORIGINAL — CUSTOMER COPY",
  "1ST COPY — PAD",
] as const;

function formatProductDescription(code?: string, desc?: string): string {
  const resolvedDesc = normalizeLegacyHcbDescription(code, desc);
  const codeUpper = (code || "").toUpperCase();
  const isHcb24 = resolvedDesc.toUpperCase().includes("HCB 24") || codeUpper.includes("24");
  return isHcb24
    ? resolvedDesc || "HCB 24 CM"
    : `${code || "Standard HCB"}${resolvedDesc ? ` (${resolvedDesc})` : ""}`;
}

export function DeliveryInvoiceModal({ data, onClose }: DeliveryInvoiceModalProps) {
  const { company, sales, orders, customers } = useData();
  const [printMode, setPrintMode] = useState<"three" | "two" | "single">("three");
  const [blankInvoiceCount, setBlankInvoiceCount] = useState<1 | 2 | 3 | 4>(1);

  // Isolate printable modal during window.print()
  useEffect(() => {
    document.body.classList.add("modal-print-active");
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, []);

  const lineItems: DeliveryInvoiceLineItem[] =
    data.items && data.items.length > 0
      ? data.items
      : [
          {
            hcbTypeCode: data.hcbTypeCode,
            hcbTypeName: data.hcbTypeName,
            hcbDescription: data.hcbDescription,
            quantity: data.quantity,
            unitPrice: data.unitPrice,
            totalPrice: data.totalPrice ?? data.quantity * (data.unitPrice ?? 0),
          },
        ];

  const totalQty =
    lineItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0) || data.quantity;
  const lineItemsGross = lineItems.reduce(
    (sum, item) => sum + (item.totalPrice ?? (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0)),
    0
  );
  const whtAmount =
    data.withVat && data.withWht ? Math.max(0, Number(data.whtAmount) || 0) : 0;
  const grossAmount =
    data.grossTotal ?? (lineItemsGross > 0 ? lineItemsGross : (data.totalPrice ?? 0) + whtAmount);
  const totalAmount =
    data.totalPrice ?? Math.max(0, grossAmount - whtAmount);
  const copiesToRender: readonly string[] =
    printMode === "three"
      ? THREE_COPY_LABELS
      : printMode === "two"
      ? TWO_COPY_LABELS
      : ["ORIGINAL — CUSTOMER COPY"];

  const distributionNote =
    printMode === "three"
      ? "Original to Customer, 1st Copy to Accounts, 2nd Copy to Pad"
      : printMode === "two"
      ? "Original to Customer, 1st Copy to Pad"
      : "Original to Customer";

  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);
  const isBlank = Boolean(data.isBlankTemplate);
  const effectiveCustomerName = isBlank ? data.customerName?.trim() || "" : data.customerName;
  const normalizedDataInvoiceNo = toGdnDocumentNumber(data.invoiceNo);
  const allKnownInvoiceNos = [
    ...sales.map((s) => s.invoice_no),
    ...orders.flatMap((o) => (o.dispatches || []).map((d) => d.sale_invoice_no)),
  ];
  const startingBlankInvoiceNo = isBlank
    ? normalizedDataInvoiceNo ||
      getNextCustomerInvoiceNumber(
        allKnownInvoiceNos,
        effectiveCustomerName,
        3,
        customers
      )
    : normalizedDataInvoiceNo || "GDN";
  const batchInvoiceNos = isBlank
    ? getSequentialInvoiceBatch(startingBlankInvoiceNo, blankInvoiceCount)
    : [normalizedDataInvoiceNo || "GDN"];
  const sheetsToRender = batchInvoiceNos.flatMap((invNo, batchIdx) =>
    copiesToRender.map((copyLabel, copyIdx) => ({
      invNo,
      batchIdx,
      copyLabel,
      copyIdx,
    }))
  );

  const derivedLoadedFrom = (() => {
    if (data.loadedFrom?.trim()) return data.loadedFrom.trim();
    const machineGroups = new Map<string, string[]>();
    lineItems.forEach((item) => {
      const code = item.machineCode?.trim();
      if (!code) return;
      const itemLabel = item.hcbTypeCode || "HCB";
      const list = machineGroups.get(code) || [];
      list.push(`${itemLabel}: ${formatNumber(item.quantity)}`);
      machineGroups.set(code, list);
    });
    if (machineGroups.size === 0) return "";
    if (machineGroups.size === 1) {
      return Array.from(machineGroups.keys())[0];
    }
    return Array.from(machineGroups.entries())
      .map(([mCode, details]) => `${mCode} (${details.join(", ")})`)
      .join(" · ");
  })();

  const renderInvoiceSheet = (
    copyLabel: string,
    index: number,
    totalSheets: number,
    sheetInvoiceNo?: string
  ) => {
    const isLastCopy = index === totalSheets - 1;
    const upperCopyLabel = copyLabel.toUpperCase();
    const showLoadedFrom = printMode === "single" || upperCopyLabel.includes("PAD");
    const isCustomerCopy = upperCopyLabel.includes("CUSTOMER");
    let watermarkText = "";
    if (!isCustomerCopy) {
      watermarkText = "COPY";
    }

    if (isBlank) {
      return (
        <div
          key={`${sheetInvoiceNo || "blank"}-${copyLabel}-${index}`}
          id={index === 0 ? "printable-document-sheet" : undefined}
          className={`printable-document-copy p-5 sm:p-6 bg-white text-slate-950 relative overflow-hidden shadow-none ${
            !isLastCopy ? "printable-copy-break" : ""
          }`}
        >
          {watermarkText && (
            <div
              aria-hidden="true"
              className="invoice-diagonal-watermark absolute inset-0 flex items-center justify-center pointer-events-none z-0 overflow-hidden select-none"
            >
              <span
                className="invoice-diagonal-watermark-text block font-black uppercase text-center whitespace-nowrap"
                style={{
                  transform: "rotate(-34deg)",
                  fontSize: "clamp(6rem, 17vw, 10.5rem)",
                  lineHeight: 1,
                  letterSpacing: "0.2em",
                  color: "#bfc8d4",
                }}
              >
                {watermarkText}
              </span>
            </div>
          )}
          <div className="relative z-10 space-y-3.5">
            {/* Header */}
            <div className="border-b-2 border-slate-900 pb-3 space-y-2.5">
              <div className="text-center space-y-1">
                <h1 className="text-2xl sm:text-3xl font-black text-slate-950 uppercase tracking-tight font-serif">
                  {companyName}
                </h1>
                <p className="text-sm sm:text-base text-slate-900 font-sans font-bold">
                  Tel: {companyPhone} · {companyAddress}
                </p>
                {companyTin && (
                  <p className="text-sm sm:text-base text-slate-950 font-mono font-black tracking-wide">
                    TIN: {companyTin}
                  </p>
                )}
              </div>

              <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-slate-400">
                <h2 className="text-sm sm:text-base font-black text-slate-950 font-sans tracking-wider uppercase">
                  GOODS DELIVERY NOTE
                </h2>
                <div className="text-right">
                  <p className="text-lg sm:text-xl font-black text-slate-950 font-mono tracking-tight leading-none">
                    #{sheetInvoiceNo ? sheetInvoiceNo : "______-__________"}
                  </p>
                </div>
              </div>
            </div>

            {/* Blank Info Grid (Customer Card + Invoice # Pre-filled when opened from Customer) */}
            <div className="grid grid-cols-2 gap-4 text-xs border-b border-slate-400 pb-3">
              <div className="space-y-2">
                <div>
                  <span className="text-[11px] uppercase font-bold text-slate-700 block">
                    Deliver To / Customer Name:
                  </span>
                  {effectiveCustomerName ? (
                    <p className="text-sm sm:text-base font-black text-slate-950 mt-0.5">
                      {effectiveCustomerName}
                    </p>
                  ) : (
                    <div className="h-5 border-b border-slate-700 w-full" />
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[11px] uppercase font-bold text-slate-700 block">Tel:</span>
                    {data.customerPhone ? (
                      <p className="text-xs font-mono font-bold text-slate-950 mt-0.5">
                        {data.customerPhone}
                      </p>
                    ) : (
                      <div className="h-4 border-b border-slate-700 w-full" />
                    )}
                  </div>
                  <div>
                    <span className="text-[11px] uppercase font-bold text-slate-700 block">Customer TIN:</span>
                    {data.customerTin ? (
                      <p className="text-xs font-mono font-bold text-slate-950 mt-0.5">
                        {data.customerTin}
                      </p>
                    ) : (
                      <div className="h-4 border-b border-slate-700 w-full" />
                    )}
                  </div>
                </div>
                <div>
                  <span className="text-[11px] uppercase font-bold text-slate-700 block">
                    Delivery Site / Address:
                  </span>
                  {data.deliveryLocation ? (
                    <p className="text-xs font-bold text-slate-900 mt-0.5">
                      {data.deliveryLocation}
                    </p>
                  ) : (
                    <div className="h-5 border-b border-slate-700 w-full" />
                  )}
                </div>
              </div>

              <div className="text-right space-y-2">
                <div>
                  <span className="text-[11px] uppercase font-bold text-slate-700 block">
                    Date (GC / EC):
                  </span>
                  <p className="text-xs font-mono font-bold text-slate-900 mt-1">
                    ____ / ____ / 20____ &nbsp; (EC: ____ / ____ / ____)
                  </p>
                </div>
              </div>
            </div>

            {/* Empty 4-Row Writable Table */}
            <div className="space-y-2">
              <table className="w-full text-xs text-left border border-slate-900 bg-transparent">
                <thead className="bg-transparent text-slate-950 font-black border-b-2 border-slate-900 uppercase text-[11px]">
                  <tr>
                    <th className="py-2 px-2.5 border-r border-slate-400 w-10">No.</th>
                    <th className="py-2 px-3 border-r border-slate-400">HCB Block Type / Description</th>
                    <th className="py-2 px-3 border-r border-slate-400 text-right w-24">Qty (Blocks)</th>
                    <th className="py-2 px-3 border-r border-slate-400 text-right w-24">Unit Price</th>
                    <th className="py-2 px-3 text-right w-28">Total Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400 bg-transparent">
                  {[1, 2, 3, 4].map((rowNum) => (
                    <tr key={rowNum} className="h-9 bg-transparent">
                      <td className="py-2 px-2.5 font-bold font-mono border-r border-slate-400 text-center">
                        {rowNum}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-400" />
                      <td className="py-2 px-3 border-r border-slate-400" />
                      <td className="py-2 px-3 border-r border-slate-400" />
                      <td className="py-2 px-3" />
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-transparent font-bold border-t-2 border-slate-900 h-9">
                    <td colSpan={2} className="py-2 px-3 text-slate-950 uppercase text-[11px] border-r border-slate-400">
                      Total Load
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-900 border-r border-slate-400">
                      &nbsp;
                    </td>
                    <td className="py-2 px-3 text-right text-slate-950 text-[11px] uppercase border-r border-slate-400">
                      Total:
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-900">
                      &nbsp;
                    </td>
                  </tr>
                </tfoot>
              </table>

              <div className="px-3 py-2 border border-slate-900 bg-transparent text-xs">
                <div className="flex items-end gap-2">
                  <span className="text-[11px] uppercase font-bold text-slate-800 shrink-0">
                    Amount in Words:
                  </span>
                  <div className="flex-1 h-4 border-b border-slate-700" />
                </div>
              </div>
            </div>

            {/* Blank Transport & Logistics Box */}
            <div className="p-3 border border-slate-900 bg-transparent text-xs space-y-2.5">
              <span className="text-[11px] uppercase font-bold text-slate-700 block">
                Transport &amp; Delivery Logistics
              </span>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <span className="text-[11px] text-slate-700 block">Truck License Plate:</span>
                  <div className="h-5 border-b border-slate-700 w-full" />
                </div>
                <div>
                  <span className="text-[11px] text-slate-700 block">Driver / Transporter:</span>
                  <div className="h-5 border-b border-slate-700 w-full" />
                </div>
                <div>
                  <span className="text-[11px] text-slate-700 block">Prepared / Released By:</span>
                  <div className="h-5 border-b border-slate-700 w-full" />
                </div>
              </div>
              <div className="pt-1 border-t border-slate-300 flex items-end gap-2 text-xs text-slate-900">
                <span className="font-bold text-slate-950 shrink-0">Notes:</span>
                <div className="flex-1 h-4 border-b border-slate-700" />
              </div>
            </div>

            {/* Signatures Section */}
            <div className="pt-4 border-t border-slate-400 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-5 text-[11px] text-slate-800 font-sans">
              <div>
                <p className="font-bold text-slate-950 uppercase">Issued By ({companyName})</p>
                <p className="text-[9.5px] font-semibold text-slate-700 leading-tight mt-0.5">
                  ያወጣው / ያስረከበው ({companyName})
                </p>
                <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
                <p className="text-[10px] text-slate-700 mt-1">
                  Signature &amp; Date <span className="text-[9px] text-slate-600">· ፊርማ እና ቀን</span>
                </p>
              </div>
              <div>
                <p className="font-bold text-slate-950 uppercase">Transporter / Driver</p>
                <p className="text-[9.5px] font-semibold text-slate-700 leading-tight mt-0.5">
                  አጓጓዥ / ሹፌር
                </p>
                <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
                <p className="text-[10px] text-slate-700 mt-1">
                  Signature &amp; Date <span className="text-[9px] text-slate-600">· ፊርማ እና ቀን</span>
                </p>
              </div>
              <div>
                <p className="font-bold text-slate-950 uppercase">Site Delivery Receiver</p>
                <p className="text-[9.5px] font-semibold text-slate-700 leading-tight mt-0.5">
                  ተቀባይ (በሳይቱ የተረከበው)
                </p>
                <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1" />
                <p className="text-[10px] text-slate-700 mt-0.5">
                  Receiver Name <span className="text-[9px] text-slate-600">· የተቀባይ ስም</span>
                </p>
                <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1.5" />
                <p className="text-[10px] text-slate-700 mt-0.5">
                  Signature &amp; Date <span className="text-[9px] text-slate-600">· ፊርማ እና ቀን</span>
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="pt-2 border-t border-slate-400 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <p className="text-slate-800 font-semibold">
                <span className="font-bold text-slate-950">Dist:</span> {distributionNote}
              </p>
              <span className="px-2.5 py-0.5 border-2 border-slate-900 bg-transparent text-slate-950 font-black uppercase tracking-wider shrink-0">
                {copyLabel}
              </span>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        key={`${copyLabel}-${index}`}
        id={index === 0 ? "printable-document-sheet" : undefined}
        className={`printable-document-copy p-5 sm:p-6 bg-white text-slate-950 relative overflow-hidden shadow-none ${
          !isLastCopy ? "printable-copy-break" : ""
        }`}
      >
        {watermarkText && (
          <div
            aria-hidden="true"
            className="invoice-diagonal-watermark absolute inset-0 flex items-center justify-center pointer-events-none z-0 overflow-hidden select-none"
          >
            <span
              className="invoice-diagonal-watermark-text block font-black uppercase text-center whitespace-nowrap"
              style={{
                transform: "rotate(-34deg)",
                fontSize: "clamp(6rem, 17vw, 10.5rem)",
                lineHeight: 1,
                letterSpacing: "0.2em",
                color: "#bfc8d4",
              }}
            >
              {watermarkText}
            </span>
          </div>
        )}
        <div className="relative z-10 space-y-4">
          {/* Header: Centered Company Name, Phone & Address, TIN (Larger Print Typography, No Background Graphics) */}
          <div className="border-b-2 border-slate-900 pb-3 space-y-2.5">
            <div className="text-center space-y-1">
              <h1 className="text-2xl sm:text-3xl font-black text-slate-950 uppercase tracking-tight font-serif">
                {companyName}
              </h1>
              <p className="text-sm sm:text-base text-slate-900 font-sans font-bold">
                Tel: {companyPhone} · {companyAddress}
              </p>
              {companyTin && (
                <p className="text-sm sm:text-base text-slate-950 font-mono font-black tracking-wide">
                  TIN: {companyTin}
                </p>
              )}
            </div>

            <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-slate-400">
              <h2 className="text-sm sm:text-base font-black text-slate-950 font-sans tracking-wider uppercase">
                GOODS DELIVERY NOTE
              </h2>
              <div className="text-right">
                <p className="text-xl sm:text-2xl font-black text-slate-950 font-mono tracking-tight leading-none">
                  #{normalizedDataInvoiceNo || "GDN"}
                </p>
                {data.tripNumber && (
                  <p className="text-xs text-slate-800 font-bold mt-1">
                    Trip #{data.tripNumber}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Document Info Grid */}
          <div className="grid grid-cols-2 gap-4 text-xs border-b border-slate-400 pb-3">
            <div className="space-y-1">
              <span className="text-[11px] uppercase font-bold text-slate-700 block">Deliver To / Customer:</span>
              <p className="text-base font-black text-slate-950">{data.customerName}</p>
              {data.customerPhone && (
                <p className="text-xs sm:text-sm text-slate-900 font-bold font-mono">Tel: {data.customerPhone}</p>
              )}
              {data.customerTin && (
                <p className="text-xs sm:text-sm text-slate-900 font-bold font-mono">TIN: {data.customerTin}</p>
              )}
              {data.deliveryLocation?.trim() && (
                <div className="pt-0.5">
                  <span className="text-[11px] uppercase font-bold text-slate-700 block">Delivery Site / Address:</span>
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    {data.deliveryLocation.trim()}
                  </p>
                </div>
              )}
            </div>

            <div className="text-right space-y-1.5">
              <div>
                <span className="text-[11px] uppercase font-bold text-slate-700 block">Dispatch Date:</span>
                <p className="text-xs sm:text-sm font-bold text-slate-950">{formatGregorianDateWithDay(data.date)}</p>
                <p className="text-xs text-slate-800 font-semibold">EC: {formatDateWithDay(data.date)}</p>
              </div>
              {data.orderNumber && (
                <div className="mt-1">
                  <span className="text-[11px] uppercase font-bold text-slate-700 block">Contract / Order Ref:</span>
                  <p className="text-xs sm:text-sm font-mono font-bold text-slate-950">{data.orderNumber}</p>
                </div>
              )}
              {data.fsNo?.trim() && (
                <div className="mt-1">
                  <span className="text-[11px] uppercase font-bold text-slate-700 block">Commercial Invoice (FS No #):</span>
                  <p className="text-xs sm:text-sm font-mono font-bold text-slate-950">{data.fsNo.trim()}</p>
                </div>
              )}
            </div>
          </div>

          {/* Itemized Delivery Table (No Background Shading) */}
          <div className="space-y-2">
            <table className="w-full text-xs text-left border border-slate-900 bg-white">
              <thead className="print-table-head bg-slate-100 text-slate-950 font-bold border-b-2 border-slate-900 uppercase text-[11px] tracking-wide">
                <tr>
                  <th className="py-2.5 px-3 border-r border-slate-300">Item #</th>
                  <th className="py-2.5 px-3 border-r border-slate-300">Product Description</th>
                  <th className="py-2.5 px-3 text-right border-r border-slate-300">Dispatched Qty</th>
                  <th className="py-2.5 px-3 text-right border-r border-slate-300">Unit Price</th>
                  <th className="py-2.5 px-3 text-right">Total Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300 bg-transparent">
                {lineItems.map((item, rowIdx) => {
                  const lineDesc = formatProductDescription(item.hcbTypeCode, item.hcbDescription);
                  const lineAmount =
                    item.totalPrice ?? (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                  return (
                    <tr key={`${item.hcbTypeCode || "item"}-${rowIdx}`} className="bg-transparent">
                      <td className="py-2 px-3 font-bold font-mono border-r border-slate-300">{rowIdx + 1}</td>
                      <td className="py-2 px-3 border-r border-slate-300">
                        <div className="font-bold text-slate-950">{lineDesc}</div>
                        {item.hcbTypeName && item.hcbTypeName !== item.hcbTypeCode && (
                          <div className="text-[11px] text-slate-700">{item.hcbTypeName}</div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-black tabular-nums text-slate-950 border-r border-slate-300">
                        {formatNumber(item.quantity)} blocks
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-slate-900 font-semibold border-r border-slate-300">
                        {item.unitPrice ? formatCurrency(item.unitPrice) : "—"}
                      </td>
                      <td className="py-2 px-3 text-right font-black tabular-nums text-slate-950">
                        {lineAmount ? formatCurrency(lineAmount) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-transparent font-bold border-t-2 border-slate-900">
                  <td colSpan={2} className="py-2 px-3 text-slate-900 uppercase text-[11px] border-r border-slate-300">
                    Total Dispatched Load ({lineItems.length} {lineItems.length === 1 ? "Item" : "Items"})
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-slate-950 font-black border-r border-slate-300">
                    {formatNumber(totalQty)} blocks
                  </td>
                  <td className="py-2 px-3 text-right text-slate-900 text-[11px] uppercase border-r border-slate-300">
                    {whtAmount > 0 ? "Gross (Incl. VAT):" : "Total:"}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-slate-950 font-black text-sm">
                    {whtAmount > 0
                      ? grossAmount
                        ? formatCurrency(grossAmount)
                        : "—"
                      : totalAmount
                      ? formatCurrency(totalAmount)
                      : "—"}
                  </td>
                </tr>
                {whtAmount > 0 && (
                  <>
                    <tr className="bg-transparent border-t border-slate-300 text-xs">
                      <td colSpan={4} className="py-1.5 px-3 text-right text-slate-800 font-semibold border-r border-slate-300">
                        Less 3% WHT (of Before VAT {formatCurrency(grossAmount / 1.15)}):
                      </td>
                      <td className="py-1.5 px-3 text-right tabular-nums text-slate-950 font-bold">
                        -{formatCurrency(whtAmount)}
                      </td>
                    </tr>
                    <tr className="bg-transparent font-bold border-t-2 border-slate-900">
                      <td colSpan={4} className="py-2 px-3 text-right text-slate-950 text-[11px] uppercase border-r border-slate-300">
                        Net Payable Total:
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-slate-950 font-black text-sm">
                        {totalAmount ? formatCurrency(totalAmount) : "—"}
                      </td>
                    </tr>
                  </>
                )}
              </tfoot>
            </table>

            {/* Amount in Words */}
            <div className="px-3 py-2 border border-slate-900 bg-transparent text-xs flex flex-wrap items-baseline gap-1.5">
              <span className="text-[11px] uppercase font-bold text-slate-800">Amount in Words:</span>
              <span className="font-bold text-slate-950">
                {totalAmount > 0 ? amountInEnglishWords(totalAmount) : "—"}
              </span>
            </div>
          </div>

          {/* Order Progress Note if Applicable (Per HCB Block Type) */}
          {data.orderProgressByType && data.orderProgressByType.length > 0 ? (
            <div className="p-2.5 border border-slate-900 bg-transparent text-xs space-y-1.5">
              <span className="font-semibold text-slate-800 block">Contract Order Progress:</span>
              <div className="space-y-1">
                {data.orderProgressByType.map((prog, progIdx) => (
                  <div
                    key={`${prog.hcbTypeCode}-${progIdx}`}
                    className="flex flex-wrap items-center justify-between gap-2 font-mono font-bold text-slate-950"
                  >
                    <span>{prog.hcbTypeCode}</span>
                    <span>
                      {formatNumber(prog.dispatchedQty)} of {formatNumber(prog.orderTotalQty)} blocks {prog.hcbTypeCode}{" "}
                      {prog.remainingQty > 0 ? (
                        <span className="text-slate-700 font-normal">
                          ({formatNumber(prog.remainingQty)} blocks remaining)
                        </span>
                      ) : (
                        <span className="text-slate-950 font-bold">(Completed)</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            data.remainingQty !== undefined &&
            data.orderTotalQty !== undefined && (
              <div className="p-2.5 border border-slate-900 bg-transparent text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">Contract Order Progress:</span>
                <span className="font-mono font-bold text-slate-950">
                  {formatNumber(Math.max(0, data.orderTotalQty - data.remainingQty))} of{" "}
                  {formatNumber(data.orderTotalQty)} blocks
                  {data.hcbTypeCode ? ` ${data.hcbTypeCode}` : ""}
                  {data.remainingQty > 0 ? (
                    <span className="text-slate-700 ml-1.5 font-normal">
                      ({formatNumber(data.remainingQty)} blocks remaining)
                    </span>
                  ) : (
                    <span className="text-slate-950 ml-1.5 font-bold">(Completed)</span>
                  )}
                </span>
              </div>
            )
          )}

          {/* Transport & Haulage Logistics (No Background Shading) */}
          <div className="p-3 border border-slate-900 bg-transparent text-xs space-y-1.5">
            <span className="text-[11px] uppercase font-bold text-slate-700 block">
              Transport &amp; Dispatch Logistics
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <span className="text-[11px] text-slate-700 block">Truck License Plate:</span>
                <span className="font-mono font-bold text-slate-950">
                  {data.truckPlate || "—"}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-700 block">Driver / Transporter:</span>
                <span className="font-semibold text-slate-950">
                  {data.driverName || "—"}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-700 block">Plant Gate Dispatcher:</span>
                <span className="font-semibold text-slate-950">
                  {data.dispatcherName || "Rozi"}
                </span>
              </div>
            </div>
            {(() => {
              const isDispatchInvoice = Boolean(data.orderNumber || data.tripNumber);
              const dispatchPrefix = isDispatchInvoice
                ? `Trip #${data.tripNumber || 1}${data.orderNumber ? ` for order ${data.orderNumber}` : ""}`
                : "";
              const rawNotes = (data.notes || "").trim();
              const cleanedExtraNotes = isDispatchInvoice
                ? rawNotes
                    .replace(/^Trip\s*#\d+\s+for\s+Order\s+[^\s.]+\.?\s*(?:Truck:\s*[^.]*\.\s*Driver:\s*[^.]*\.\s*)?/i, "")
                    .trim()
                : rawNotes;

              if (!dispatchPrefix && !cleanedExtraNotes) return null;

              return (
                <div className="pt-1 border-t border-slate-300 text-xs text-slate-800">
                  <span className="font-bold text-slate-950">Trip Note: </span>
                  {dispatchPrefix && (
                    <span className="font-semibold text-slate-950">{dispatchPrefix}</span>
                  )}
                  {cleanedExtraNotes && (
                    <span>{dispatchPrefix ? ` — ${cleanedExtraNotes}` : cleanedExtraNotes}</span>
                  )}
                </div>
              );
            })()}
            {showLoadedFrom && (
              <div className="pt-1 border-t border-slate-300 text-xs text-slate-900">
                <span className="font-bold text-slate-950">Loaded From: </span>
                <span className="font-mono font-bold text-slate-950">
                  {derivedLoadedFrom || "M1, M2 (________)"}
                </span>
              </div>
            )}
          </div>

          {/* Signatures Section: Factory Dispatcher, Transporter/Driver, Site Delivery Receiver */}
          <div className="pt-5 border-t border-slate-400 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-5 text-[11px] text-slate-800 font-sans">
            <div>
              <p className="font-bold text-slate-950 uppercase">Issued / Dispatched By ({companyName})</p>
              <p className="text-[9.5px] font-semibold text-slate-700 leading-tight mt-0.5">
                ያወጣው / ያስረከበው ({companyName})
              </p>
              <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
              <p className="text-[10px] text-slate-700 mt-1">
                Signature &amp; Date <span className="text-[9px] text-slate-600">· ፊርማ እና ቀን</span>
              </p>
            </div>
            <div>
              <p className="font-bold text-slate-950 uppercase">Transporter / Driver</p>
              <p className="text-[9.5px] font-semibold text-slate-700 leading-tight mt-0.5">
                አጓጓዥ / ሹፌር
              </p>
              <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
              <p className="text-[10px] text-slate-700 mt-1">
                Signature &amp; Date <span className="text-[9px] text-slate-600">· ፊርማ እና ቀን</span>
              </p>
            </div>
            <div>
              <p className="font-bold text-slate-950 uppercase">Site Delivery Receiver</p>
              <p className="text-[9.5px] font-semibold text-slate-700 leading-tight mt-0.5">
                ተቀባይ (በሳይቱ የተረከበው)
              </p>
              <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1" />
              <p className="text-[10px] text-slate-700 mt-0.5">
                Receiver Name <span className="text-[9px] text-slate-600">· የተቀባይ ስም</span>
              </p>
              <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1.5" />
              <p className="text-[10px] text-slate-700 mt-0.5">
                Signature &amp; Date <span className="text-[9px] text-slate-600">· ፊርማ እና ቀን</span>
              </p>
            </div>
          </div>

          {/* Bottom Copy Name & Distribution Footer (Outlined label, no background fill) */}
          <div className="pt-2.5 border-t border-slate-400 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <p className="text-slate-800 font-semibold">
              <span className="font-bold text-slate-950">Dist:</span> {distributionNote}
            </p>
            <span className="px-2.5 py-0.5 border-2 border-slate-900 bg-white text-slate-950 font-black uppercase tracking-wider shrink-0">
              {copyLabel}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const modalContent = (
    <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-2 sm:p-6 bg-slate-900/55 backdrop-blur-[2px] print:bg-white print:p-0">
      <div className="print-modal-content glass-popup w-full max-w-2xl my-auto max-h-[94dvh] flex flex-col bg-slate-100 text-slate-900 rounded-xl border border-slate-200 overflow-hidden print:bg-white print:max-h-none print:border-none print:shadow-none print:w-full print:rounded-none">
        {/* Modal Controls Bar (Hidden during Print) */}
        <div className="p-3.5 sm:p-4 border-b border-slate-200 bg-white shrink-0 space-y-2.5 print:hidden no-print">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                {isBlank ? "Blank Goods Delivery Note" : "Goods Delivery Note & Gate Pass"}
              </h3>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {isBlank ? (
                  <>
                    {startingBlankInvoiceNo
                      ? batchInvoiceNos.length > 1
                        ? `${batchInvoiceNos[0]} to ${batchInvoiceNos[batchInvoiceNos.length - 1]}`
                        : batchInvoiceNos[0]
                      : "New Customer Blank Form"}{" "}
                    · {blankInvoiceCount} GDN{blankInvoiceCount === 1 ? "" : "s"} ×{" "}
                    {copiesToRender.length} cop{copiesToRender.length === 1 ? "y" : "ies"} ={" "}
                    {sheetsToRender.length} sheet{sheetsToRender.length === 1 ? "" : "s"}
                  </>
                ) : printMode === "three" ? (
                  "3 copies: Original (Customer) · 1st Copy (Accounts) · 2nd Copy (Pad)"
                ) : printMode === "two" ? (
                  "2 copies: Original (Customer) · 1st Copy (Pad)"
                ) : (
                  "1 copy: Original (Customer)"
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-1 rounded-lg bg-slate-100 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setPrintMode("three")}
                  className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap min-h-[36px] ${
                    printMode === "three"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  3 Copies
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode("two")}
                  className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap min-h-[36px] ${
                    printMode === "two"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                  title="2 Copies (Customer & Pad)"
                >
                  2 Copies
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode("single")}
                  className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap min-h-[36px] ${
                    printMode === "single"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  1 Copy
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  document.body.classList.add("modal-print-active");
                  window.focus();
                  window.print();
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[38px]"
              >
                {isBlank
                  ? `Print ${sheetsToRender.length} Sheet${sheetsToRender.length === 1 ? "" : "s"}`
                  : printMode === "three"
                  ? "Print 3 Copies"
                  : printMode === "two"
                  ? "Print 2 Copies"
                  : "Print Delivery Note"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0 min-h-[38px]"
              >
                Close
              </button>
            </div>
          </div>

          {isBlank && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600">Next GDNs:</span>
                <div className="inline-flex p-1 rounded-lg bg-slate-100 text-xs font-semibold">
                  {([1, 2, 3, 4] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setBlankInvoiceCount(cnt)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap min-h-[32px] ${
                        blankInvoiceCount === cnt
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {cnt} {cnt === 1 ? "GDN" : "GDNs"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Printable Document Sheets */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-6 bg-slate-100/90 print:bg-white print:p-0 print:space-y-0 print:overflow-visible">
          {sheetsToRender.map((sheet, idx) =>
            renderInvoiceSheet(sheet.copyLabel, idx, sheetsToRender.length, sheet.invNo)
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
