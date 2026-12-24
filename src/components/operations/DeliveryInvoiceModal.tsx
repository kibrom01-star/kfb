import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import {
  formatExactCurrency as formatCurrency,
  formatNumber,
  formatDateWithDay,
  formatGregorianDateWithDay,
  getSequentialInvoiceBatch,
  getNextCustomerInvoiceNumber,
  toGdnDocumentNumber,
} from "../../lib/format";
import { amountInEnglishWords } from "../../lib/amountInWords";
import { normalizeLegacyHcbDescription, getCompanyPrintDetails } from "../../lib/constants";
import { PdfWatermark } from "../common/PdfWatermark";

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
  const displayTotal = grossAmount > 0 ? grossAmount : totalAmount;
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
  const cashierName = (company?.cashier_name || "").trim();
  const isBlank = Boolean(data.isBlankTemplate);
  const enStyle = { fontSize: "13px", lineHeight: 1.25 } as const;
  const amStyle = { fontSize: "12px", lineHeight: 1.25 } as const;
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
          className={`printable-document-copy isolate p-5 sm:p-6 bg-white text-slate-950 relative overflow-hidden shadow-none ${
            !isLastCopy ? "printable-copy-break" : ""
          }`}
        >
          <PdfWatermark text={watermarkText} />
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
                <div>
                  <h2
                    className="font-black text-slate-950 font-sans tracking-wider uppercase"
                    style={{ fontSize: "15px", lineHeight: 1.25 }}
                  >
                    GOODS DELIVERY NOTE
                  </h2>
                  <span className="font-bold text-slate-700 font-sans block" style={amStyle}>
                    የዕቃ ማስረከቢያ ሰነድ
                  </span>
                </div>
                <div className="text-right">
                  <p className="text-lg sm:text-xl font-black text-slate-950 font-mono tracking-tight leading-none">
                    #{sheetInvoiceNo ? sheetInvoiceNo : "______-__________"}
                  </p>
                </div>
              </div>
            </div>

            {/* Blank Info Grid (Customer Card + Invoice # Pre-filled when opened from Customer) */}
            <div className="grid grid-cols-2 gap-4 border-b border-slate-400 pb-3">
              <div className="space-y-2">
                <div>
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Deliver To / Customer Name:
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    የደንበኛው / የድርጅቱ ስም:
                  </span>
                  {effectiveCustomerName ? (
                    <p
                      className="font-black text-slate-950 mt-0.5"
                      style={{ fontSize: "15px", lineHeight: 1.25 }}
                    >
                      {effectiveCustomerName}
                    </p>
                  ) : (
                    <div className="h-5 border-b border-slate-700 w-full" />
                  )}
                </div>
                <div>
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Customer TIN:
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    የግብር ከፋይ መለያ (TIN):
                  </span>
                  {data.customerTin ? (
                    <p className="font-mono font-bold text-slate-950 mt-0.5" style={enStyle}>
                      {data.customerTin}
                    </p>
                  ) : (
                    <div className="h-4 border-b border-slate-700 w-full" />
                  )}
                </div>
                <div>
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Delivery Site / Address:
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    የመረከቢያ ቦታ / አድራሻ:
                  </span>
                  {data.deliveryLocation ? (
                    <p className="font-bold text-slate-900 mt-0.5" style={enStyle}>
                      {data.deliveryLocation}
                    </p>
                  ) : (
                    <div className="h-5 border-b border-slate-700 w-full" />
                  )}
                </div>
              </div>

              <div className="text-right space-y-2">
                <div>
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Date:
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    ቀን:
                  </span>
                  <p className="font-mono font-bold text-slate-900 mt-1" style={enStyle}>
                    ___/____/20____
                  </p>
                </div>
              </div>
            </div>

            {/* Empty 4-Row Writable Table */}
            <div className="space-y-2">
              <table className="w-full text-left border border-slate-900 bg-transparent">
                <thead className="bg-transparent text-slate-950 font-black border-b-2 border-slate-900">
                  <tr>
                    <th className="py-2 px-2.5 border-r border-slate-400 w-12 align-top">
                      <span className="block uppercase" style={enStyle}>No.</span>
                      <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>ተ.ቁ</span>
                    </th>
                    <th className="py-2 px-3 border-r border-slate-400 align-top">
                      <span className="block uppercase" style={enStyle}>HCB Block Type / Description</span>
                      <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>የዕቃው ዓይነት / መግለጫ</span>
                    </th>
                    <th className="py-2 px-3 border-r border-slate-400 text-right w-28 align-top">
                      <span className="block uppercase" style={enStyle}>Qty (Blocks)</span>
                      <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>ብዛት</span>
                    </th>
                    <th className="py-2 px-3 border-r border-slate-400 text-right w-28 align-top">
                      <span className="block uppercase" style={enStyle}>Unit Price</span>
                      <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>የአንዱ ዋጋ</span>
                    </th>
                    <th className="py-2 px-3 text-right w-32 align-top">
                      <span className="block uppercase" style={enStyle}>Total Amount</span>
                      <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>ጠቅላላ ዋጋ</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400 bg-transparent">
                  {[1, 2, 3, 4].map((rowNum) => (
                    <tr key={rowNum} className="h-9 bg-transparent">
                      <td
                        className="py-2 px-2.5 font-bold font-mono border-r border-slate-400 text-center"
                        style={enStyle}
                      >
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
                    <td colSpan={2} className="py-2 px-3 text-slate-950 border-r border-slate-400">
                      <span className="block uppercase" style={enStyle}>Total Load</span>
                      <span className="block font-semibold text-slate-700" style={amStyle}>ጠቅላላ ጭነት</span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-900 border-r border-slate-400">
                      &nbsp;
                    </td>
                    <td className="py-2 px-3 text-right text-slate-950 border-r border-slate-400">
                      <span className="block uppercase" style={enStyle}>Total:</span>
                      <span className="block font-semibold text-slate-700" style={amStyle}>ጠቅላላ ድምር:</span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-900">
                      &nbsp;
                    </td>
                  </tr>
                </tfoot>
              </table>

              <div className="px-3 py-2 border border-slate-900 bg-transparent">
                <div className="flex items-end gap-2">
                  <div className="shrink-0">
                    <span className="uppercase font-bold text-slate-800 block" style={enStyle}>
                      Amount in Words:
                    </span>
                    <span className="font-semibold text-slate-700 block" style={amStyle}>
                      የገንዘቡ ልክ በፊደል:
                    </span>
                  </div>
                  <div className="flex-1 h-4 border-b border-slate-700" />
                </div>
              </div>
            </div>

            {/* Blank Transport & Logistics Box */}
            <div className="p-3 border border-slate-900 bg-transparent space-y-2.5">
              <div>
                <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                  Transport &amp; Delivery Logistics
                </span>
                <span className="font-bold text-slate-600 block" style={amStyle}>
                  የትራንስፖርት እና የማስረከቢያ መረጃ
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <span className="font-semibold text-slate-700 block" style={enStyle}>Truck License Plate:</span>
                  <span className="text-slate-600 block" style={amStyle}>የመኪና ታርጋ:</span>
                  <div className="h-5 border-b border-slate-700 w-full" />
                </div>
                <div>
                  <span className="font-semibold text-slate-700 block" style={enStyle}>Driver / Transporter:</span>
                  <span className="text-slate-600 block" style={amStyle}>ሹፌር / አጓጓዥ:</span>
                  <div className="h-5 border-b border-slate-700 w-full" />
                </div>
                <div>
                  <span className="font-semibold text-slate-700 block" style={enStyle}>Prepared / Released By:</span>
                  <span className="text-slate-600 block" style={amStyle}>ያዘጋጀው / ያወጣው:</span>
                  <div className="h-5 border-b border-slate-700 w-full" />
                </div>
              </div>
              <div className="pt-1 border-t border-slate-300 flex items-end gap-2 text-slate-900">
                <div className="shrink-0">
                  <span className="font-bold text-slate-950 block" style={enStyle}>Notes:</span>
                  <span className="text-slate-700 block" style={amStyle}>ማስታወሻ:</span>
                </div>
                <div className="flex-1 h-4 border-b border-slate-700" />
              </div>
            </div>

            {/* Signatures Section */}
            <div className="pt-4 border-t border-slate-400 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-5 text-slate-800 font-sans">
              <div>
                <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                  Issued By ({companyName})
                </p>
                <p className="font-semibold text-slate-700 mt-0.5" style={amStyle}>
                  ያወጣው / ያስረከበው
                </p>
                <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
                <p className="text-slate-700 mt-1" style={enStyle}>Signature &amp; Date</p>
                <p className="text-slate-600" style={amStyle}>ፊርማ እና ቀን</p>
              </div>
              <div>
                <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                  Transporter / Driver
                </p>
                <p className="font-semibold text-slate-700 mt-0.5" style={amStyle}>
                  አጓጓዥ / ሹፌር
                </p>
                <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
                <p className="text-slate-700 mt-1" style={enStyle}>Signature &amp; Date</p>
                <p className="text-slate-600" style={amStyle}>ፊርማ እና ቀን</p>
              </div>
              <div>
                <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                  Site Delivery Receiver
                </p>
                <p className="font-semibold text-slate-700 mt-0.5" style={amStyle}>
                  ተቀባይ (በሳይቱ የተረከበው)
                </p>
                <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1" />
                <p className="text-slate-700 mt-0.5" style={enStyle}>Receiver Name</p>
                <p className="text-slate-600" style={amStyle}>የተቀባይ ስም</p>
                <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1.5" />
                <p className="text-slate-700 mt-0.5" style={enStyle}>Signature &amp; Date</p>
                <p className="text-slate-600" style={amStyle}>ፊርማ እና ቀን</p>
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
        className={`printable-document-copy isolate p-5 sm:p-6 bg-white text-slate-950 relative overflow-hidden shadow-none ${
          !isLastCopy ? "printable-copy-break" : ""
        }`}
      >
        <PdfWatermark text={watermarkText} />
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
              <div>
                <h2
                  className="font-black text-slate-950 font-sans tracking-wider uppercase"
                  style={{ fontSize: "15px", lineHeight: 1.25 }}
                >
                  GOODS DELIVERY NOTE
                </h2>
                <span className="font-bold text-slate-700 font-sans block" style={amStyle}>
                  የዕቃ ማስረከቢያ ሰነድ
                </span>
              </div>
              <div className="text-right">
                <p className="text-xl sm:text-2xl font-black text-slate-950 font-mono tracking-tight leading-none">
                  #{normalizedDataInvoiceNo || "GDN"}
                </p>
                {data.tripNumber && (
                  <p className="text-slate-800 font-bold mt-1" style={enStyle}>
                    Trip #{data.tripNumber}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Document Info Grid */}
          <div className="grid grid-cols-2 gap-4 border-b border-slate-400 pb-3">
            <div className="space-y-1">
              <div>
                <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                  Deliver To / Customer:
                </span>
                <span className="font-bold text-slate-600 block" style={amStyle}>
                  የደንበኛው / የድርጅቱ ስም:
                </span>
              </div>
              <p
                className="font-black text-slate-950"
                style={{ fontSize: "15px", lineHeight: 1.25 }}
              >
                {data.customerName}
              </p>
              {data.customerPhone && (
                <p className="text-slate-900 font-bold" style={enStyle}>
                  <span>Tel</span>{" "}
                  <span className="text-slate-600 font-semibold" style={amStyle}>(ስልክ)</span>:{" "}
                  <span className="font-mono">{data.customerPhone}</span>
                </p>
              )}
              {data.customerTin && (
                <p className="text-slate-900 font-bold" style={enStyle}>
                  <span>TIN</span>{" "}
                  <span className="text-slate-600 font-semibold" style={amStyle}>(የግብር ከፋይ መለያ)</span>:{" "}
                  <span className="font-mono">{data.customerTin}</span>
                </p>
              )}
              {data.deliveryLocation?.trim() && (
                <div className="pt-0.5">
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Delivery Site / Address:
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    የመረከቢያ ቦታ / አድራሻ:
                  </span>
                  <p className="font-bold text-slate-900" style={enStyle}>
                    {data.deliveryLocation.trim()}
                  </p>
                </div>
              )}
            </div>

            <div className="text-right space-y-1.5">
              <div>
                <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                  Dispatch Date:
                </span>
                <span className="font-bold text-slate-600 block" style={amStyle}>
                  የመላኪያ ቀን:
                </span>
                <p className="font-bold text-slate-950" style={enStyle}>
                  {formatGregorianDateWithDay(data.date)}
                </p>
                <p className="text-slate-800 font-semibold" style={amStyle}>
                  EC: {formatDateWithDay(data.date)}
                </p>
              </div>
              {data.orderNumber && (
                <div className="mt-1">
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Contract / Order Ref:
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    የውል / የትዕዛዝ ቁጥር:
                  </span>
                  <p className="font-mono font-bold text-slate-950" style={enStyle}>
                    {data.orderNumber}
                  </p>
                </div>
              )}
              {data.fsNo?.trim() && (
                <div className="mt-1">
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Commercial Invoice (FS No #):
                  </span>
                  <span className="font-bold text-slate-600 block" style={amStyle}>
                    የሽያጭ ደረሰኝ (FS ቁ.):
                  </span>
                  <p className="font-mono font-bold text-slate-950" style={enStyle}>
                    {data.fsNo.trim()}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Itemized Delivery Table (No Background Shading) */}
          <div className="space-y-2">
            <table className="w-full text-left border border-slate-900 bg-transparent">
              <thead className="bg-transparent text-slate-950 font-bold border-b-2 border-slate-900">
                <tr>
                  <th className="py-2.5 px-3 border-r border-slate-300 align-top">
                    <span className="block uppercase" style={enStyle}>Item #</span>
                    <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>ተ.ቁ</span>
                  </th>
                  <th className="py-2.5 px-3 border-r border-slate-300 align-top">
                    <span className="block uppercase" style={enStyle}>Product Description</span>
                    <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>የዕቃው ዓይነት / መግለጫ</span>
                  </th>
                  <th className="py-2.5 px-3 text-right border-r border-slate-300 align-top">
                    <span className="block uppercase" style={enStyle}>Dispatched Qty</span>
                    <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>ብዛት</span>
                  </th>
                  <th className="py-2.5 px-3 text-right border-r border-slate-300 align-top">
                    <span className="block uppercase" style={enStyle}>Unit Price</span>
                    <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>የአንዱ ዋጋ</span>
                  </th>
                  <th className="py-2.5 px-3 text-right align-top">
                    <span className="block uppercase" style={enStyle}>Total Amount</span>
                    <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>ጠቅላላ ዋጋ</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300 bg-transparent">
                {lineItems.map((item, rowIdx) => {
                  const lineDesc = formatProductDescription(item.hcbTypeCode, item.hcbDescription);
                  const lineAmount =
                    item.totalPrice ?? (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0);
                  return (
                    <tr key={`${item.hcbTypeCode || "item"}-${rowIdx}`} className="bg-transparent">
                      <td
                        className="py-2 px-3 font-bold font-mono border-r border-slate-300"
                        style={enStyle}
                      >
                        {rowIdx + 1}
                      </td>
                      <td className="py-2 px-3 border-r border-slate-300">
                        <div className="font-bold text-slate-950" style={enStyle}>{lineDesc}</div>
                        {item.hcbTypeName && item.hcbTypeName !== item.hcbTypeCode && (
                          <div className="text-slate-700" style={amStyle}>{item.hcbTypeName}</div>
                        )}
                      </td>
                      <td
                        className="py-2 px-3 text-right font-black tabular-nums text-slate-950 border-r border-slate-300"
                        style={enStyle}
                      >
                        {formatNumber(item.quantity)} blocks
                      </td>
                      <td
                        className="py-2 px-3 text-right tabular-nums text-slate-900 font-semibold border-r border-slate-300"
                        style={enStyle}
                      >
                        {item.unitPrice ? formatCurrency(item.unitPrice) : "—"}
                      </td>
                      <td
                        className="py-2 px-3 text-right font-black tabular-nums text-slate-950"
                        style={enStyle}
                      >
                        {lineAmount ? formatCurrency(lineAmount) : "—"}
                      </td>
                    </tr>
                  );
                })}
                {Array.from({ length: lineItems.length < 3 ? 2 : 1 }).map((_, emptyIdx) => (
                  <tr key={`empty-row-${emptyIdx}`} className="h-9 bg-transparent">
                    <td className="py-2 px-3 border-r border-slate-300">&nbsp;</td>
                    <td className="py-2 px-3 border-r border-slate-300">&nbsp;</td>
                    <td className="py-2 px-3 border-r border-slate-300">&nbsp;</td>
                    <td className="py-2 px-3 border-r border-slate-300">&nbsp;</td>
                    <td className="py-2 px-3">&nbsp;</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-transparent font-bold border-t-2 border-slate-900">
                  <td colSpan={2} className="py-2 px-3 text-slate-900 border-r border-slate-300">
                    <span className="block uppercase" style={enStyle}>
                      Total Dispatched Load ({lineItems.length} {lineItems.length === 1 ? "Item" : "Items"})
                    </span>
                    <span className="block font-semibold text-slate-700" style={amStyle}>
                      ጠቅላላ የተላከ ጭነት
                    </span>
                  </td>
                  <td
                    className="py-2 px-3 text-right tabular-nums text-slate-950 font-black border-r border-slate-300"
                    style={enStyle}
                  >
                    {formatNumber(totalQty)} blocks
                  </td>
                  <td className="py-2 px-3 text-right text-slate-900 border-r border-slate-300">
                    <span className="block uppercase" style={enStyle}>Total:</span>
                    <span className="block font-semibold text-slate-700" style={amStyle}>ጠቅላላ ድምር:</span>
                  </td>
                  <td
                    className="py-2 px-3 text-right tabular-nums text-slate-950 font-black"
                    style={{ fontSize: "14px", lineHeight: 1.25 }}
                  >
                    {displayTotal ? formatCurrency(displayTotal) : "—"}
                  </td>
                </tr>
              </tfoot>
            </table>

            {/* Amount in Words */}
            <div className="px-3 py-2 border border-slate-900 bg-transparent flex flex-wrap items-baseline gap-2">
              <div>
                <span className="uppercase font-bold text-slate-800 block" style={enStyle}>
                  Amount in Words:
                </span>
                <span className="font-semibold text-slate-700 block" style={amStyle}>
                  የገንዘቡ ልክ በፊደል:
                </span>
              </div>
              <span className="font-bold text-slate-950" style={enStyle}>
                {displayTotal > 0 ? amountInEnglishWords(displayTotal) : "—"}
              </span>
            </div>
          </div>

          {/* Order Progress Note if Applicable (Per HCB Block Type) */}
          {data.orderProgressByType && data.orderProgressByType.length > 0 ? (
            <div className="p-2.5 border border-slate-900 bg-transparent space-y-1.5">
              <div>
                <span className="font-bold text-slate-800 block" style={enStyle}>
                  Contract Order Progress:
                </span>
                <span className="font-semibold text-slate-600 block" style={amStyle}>
                  የትዕዛዝ አፈጻጸም:
                </span>
              </div>
              <div className="space-y-1">
                {data.orderProgressByType.map((prog, progIdx) => (
                  <div
                    key={`${prog.hcbTypeCode}-${progIdx}`}
                    className="flex flex-wrap items-center justify-between gap-2 font-mono font-bold text-slate-950"
                    style={enStyle}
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
              <div className="p-2.5 border border-slate-900 bg-transparent flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-800 block" style={enStyle}>
                    Contract Order Progress:
                  </span>
                  <span className="font-semibold text-slate-600 block" style={amStyle}>
                    የትዕዛዝ አፈጻጸም:
                  </span>
                </div>
                <span className="font-mono font-bold text-slate-950" style={enStyle}>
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
          <div className="p-3 border border-slate-900 bg-transparent space-y-2">
            <div>
              <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                Transport &amp; Dispatch Logistics
              </span>
              <span className="font-bold text-slate-600 block" style={amStyle}>
                የትራንስፖርት እና የማስረከቢያ መረጃ
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <span className="font-semibold text-slate-700 block" style={enStyle}>Truck License Plate:</span>
                <span className="text-slate-600 block" style={amStyle}>የመኪና ታርጋ:</span>
                <span className="font-mono font-bold text-slate-950" style={enStyle}>
                  {data.truckPlate || "—"}
                </span>
              </div>
              <div>
                <span className="font-semibold text-slate-700 block" style={enStyle}>Driver / Transporter:</span>
                <span className="text-slate-600 block" style={amStyle}>ሹፌር / አጓጓዥ:</span>
                <span className="font-semibold text-slate-950" style={enStyle}>
                  {data.driverName || "—"}
                </span>
              </div>
              <div>
                <span className="font-semibold text-slate-700 block" style={enStyle}>Plant Gate Dispatcher:</span>
                <span className="text-slate-600 block" style={amStyle}>ያዘጋጀው / ያወጣው:</span>
                <span className="font-semibold text-slate-950" style={enStyle}>
                  {cashierName || data.dispatcherName || "—"}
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
                <div className="pt-1 border-t border-slate-300 text-slate-800" style={enStyle}>
                  <span className="font-bold text-slate-950">Trip Note</span>{" "}
                  <span className="text-slate-600 font-semibold" style={amStyle}>(ማስታወሻ)</span>:{" "}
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
              <div className="pt-1 border-t border-slate-300 text-slate-900" style={enStyle}>
                <span className="font-bold text-slate-950">Loaded From</span>{" "}
                <span className="text-slate-600 font-semibold" style={amStyle}>(የተጫነበት)</span>:{" "}
                <span className="font-mono font-bold text-slate-950">
                  {derivedLoadedFrom || "M1, M2 (________)"}
                </span>
              </div>
            )}
          </div>

          {/* Signatures Section: Factory Dispatcher, Transporter/Driver, Site Delivery Receiver */}
          <div className="pt-5 border-t border-slate-400 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-5 text-slate-800 font-sans">
            <div>
              <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                Issued / Dispatched By ({companyName})
              </p>
              <p className="font-semibold text-slate-700 mt-0.5" style={amStyle}>
                ያወጣው / ያስረከበው
              </p>
              <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
              <p className="text-slate-700 mt-1" style={enStyle}>Signature &amp; Date</p>
              <p className="text-slate-600" style={amStyle}>ፊርማ እና ቀን</p>
            </div>
            <div>
              <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                Transporter / Driver
              </p>
              <p className="font-semibold text-slate-700 mt-0.5" style={amStyle}>
                አጓጓዥ / ሹፌር
              </p>
              <div className="h-10 border-b border-dashed border-slate-600 w-full mt-1.5" />
              <p className="text-slate-700 mt-1" style={enStyle}>Signature &amp; Date</p>
              <p className="text-slate-600" style={amStyle}>ፊርማ እና ቀን</p>
            </div>
            <div>
              <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                Site Delivery Receiver
              </p>
              <p className="font-semibold text-slate-700 mt-0.5" style={amStyle}>
                ተቀባይ (በሳይቱ የተረከበው)
              </p>
              <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1" />
              <p className="text-slate-700 mt-0.5" style={enStyle}>Receiver Name</p>
              <p className="text-slate-600" style={amStyle}>የተቀባይ ስም</p>
              <div className="h-5 border-b border-dashed border-slate-600 w-full mt-1.5" />
              <p className="text-slate-700 mt-0.5" style={enStyle}>Signature &amp; Date</p>
              <p className="text-slate-600" style={amStyle}>ፊርማ እና ቀን</p>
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
