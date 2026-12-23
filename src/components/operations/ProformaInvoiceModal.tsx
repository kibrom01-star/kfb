import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import type { ProformaInvoice } from "../../types";
import {
  formatCurrency,
  formatNumber,
  formatDateWithDay,
  formatGregorianDateWithDay,
  copyReceiptText,
} from "../../lib/format";
import { normalizeLegacyHcbDescription, getCompanyPrintDetails } from "../../lib/constants";
import { PdfWatermark } from "../common/PdfWatermark";

interface ProformaInvoiceModalProps {
  data: ProformaInvoice;
  onClose: () => void;
}

const FONT_SIZE_STORAGE_KEY = "app_proforma_en_font_size";
const FONT_SIZE_OPTIONS = [11, 12, 13, 14, 15, 16] as const;

function translatePaymentMethodAmharic(method: string): string {
  const normalized = method.trim().toLowerCase();
  if (normalized === "cash") return "በጥሬ ገንዘብ";
  if (normalized === "bank transfer") return "በባንክ ዝውውር";
  if (normalized === "cash or bank transfer") return "በጥሬ ገንዘብ ወይም በባንክ ዝውውር";
  if (normalized === "cheque") return "በቼክ";
  if (normalized === "cpo") return "በሲፒኦ";
  return method;
}

function translateUnitAmharic(unit?: string): string {
  const u = (unit || "Pcs").trim();
  if (/^pcs?$/i.test(u) || /^piece/i.test(u)) return "ፍሬ";
  if (/^blocks?$/i.test(u)) return "ብሎክ";
  return u;
}

export function ProformaInvoiceModal({ data, onClose }: ProformaInvoiceModalProps) {
  const { company } = useData();
  const [printLang, setPrintLang] = useState<"en" | "am">("en");
  const [enFontSize, setEnFontSize] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(FONT_SIZE_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= 11 && saved <= 16) return saved;
    } catch {
      // ignore storage errors
    }
    return 13;
  });

  const isAm = printLang === "am";
  const amFontSize = Math.max(8, enFontSize - 1);

  const handleFontSizeChange = (nextSize: number) => {
    setEnFontSize(nextSize);
    try {
      localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(nextSize));
    } catch {
      // ignore storage errors
    }
  };

  const {
    name: companyName,
    phone: companyPhone,
    address: companyAddress,
    tin: companyTin,
  } = getCompanyPrintDetails(company);

  const companyNameAm = company?.company_name_am?.trim() || "";
  const displayCompanyNameAm = companyNameAm || companyName;

  useEffect(() => {
    document.body.classList.add("modal-print-active");
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, []);

  const transportTextEn =
    data.transport_terms === "included"
      ? "Quoted prices include transportation costs."
      : data.transport_terms === "excluded"
      ? "Quoted prices exclude transportation costs."
      : null;

  const transportTextAm =
    data.transport_terms === "included"
      ? "የተጠቀሰው ዋጋ የትራንስፖርት ወጪን ያካትታል።"
      : data.transport_terms === "excluded"
      ? "የተጠቀሰው ዋጋ የትራንስፖርት ወጪን አያካትትም።"
      : null;

  const paymentMethodAm = data.payment_method
    ? translatePaymentMethodAmharic(data.payment_method)
    : "";

  const handleCopyText = () => {
    const lines = [
      `${companyName.toUpperCase()} — PROFORMA INVOICE #${data.proforma_no}`,
      isAm && companyNameAm ? companyNameAm : null,
      isAm
        ? `Tel: ${companyPhone} · ${companyAddress}\nስልክ: ${companyPhone} · ${companyAddress}`
        : `Tel: ${companyPhone} · ${companyAddress}`,
      companyTin
        ? isAm
          ? `TIN: ${companyTin} | የግብር ከፋይ መለያ: ${companyTin}`
          : `TIN: ${companyTin}`
        : null,
      isAm
        ? `Date: ${formatGregorianDateWithDay(data.date)} / የኢት. ቀን: ${formatDateWithDay(data.date)}`
        : `Date: ${formatGregorianDateWithDay(data.date)} (EC: ${formatDateWithDay(data.date)})`,
      isAm
        ? `Customer / ደንበኛ: ${data.customer_name}${data.customer_phone ? ` (${data.customer_phone})` : ""}`
        : `Customer: ${data.customer_name}${data.customer_phone ? ` (${data.customer_phone})` : ""}`,
      data.customer_tin ? `TIN: ${data.customer_tin}` : null,
      data.delivery_location
        ? isAm
          ? `Delivery Site / የመረከቢያ ቦታ: ${data.delivery_location}`
          : `Delivery Site: ${data.delivery_location}`
        : null,
      `----------------------------------------`,
      ...data.items.map((item, idx) => {
        const normalized = normalizeLegacyHcbDescription(undefined, item.description);
        const displayDesc =
          normalized !== item.description.trim() &&
          /^(10×20×40|15×20×40|20×20×40|HCB 24 CM)$/i.test(normalized)
            ? normalized.toUpperCase().includes("HCB 24")
              ? normalized
              : `HCB ${normalized.slice(0, 2)} (${normalized})`
            : item.description;
        const unitEn = item.unit || "Pcs";
        const unitLabel = isAm ? `${unitEn} (${translateUnitAmharic(unitEn)})` : unitEn;
        return `${idx + 1}. ${displayDesc} | Qty: ${formatNumber(item.quantity)} ${unitLabel} | Unit: ${formatCurrency(item.unit_price)} | VAT 15%: ${formatCurrency(item.vat_amount)} | Total Inc. VAT: ${formatCurrency(item.total_inc_vat)}`;
      }),
      `----------------------------------------`,
      isAm
        ? `Subtotal (Before VAT) / ንዑስ ድምር: ${formatCurrency(data.subtotal_excl_vat)}`
        : `Subtotal (Before VAT): ${formatCurrency(data.subtotal_excl_vat)}`,
      isAm
        ? `VAT (15%) / ተ.እ.ታ (15%): ${formatCurrency(data.total_vat_15)}`
        : `VAT (15%): ${formatCurrency(data.total_vat_15)}`,
      isAm
        ? `Total Amount (Incl. 15% VAT) / ጠቅላላ ድምር: ${formatCurrency(data.grand_total_inc_vat)}`
        : `Total Amount (Incl. 15% VAT): ${formatCurrency(data.grand_total_inc_vat)}`,
      transportTextEn
        ? isAm && transportTextAm
          ? `Transport Terms: ${transportTextEn}\nየትራንስፖርት ሁኔታ: ${transportTextAm}`
          : `Transport Terms: ${transportTextEn}`
        : null,
      data.payment_method
        ? isAm
          ? `Payment Method: ${data.payment_method} / የክፍያ ዘዴ: ${paymentMethodAm}`
          : `Payment Method: ${data.payment_method}`
        : null,
      data.account_number
        ? isAm
          ? `Account Number / የባንክ ሂሳብ ቁጥር: ${data.account_number}`
          : `Account Number: ${data.account_number}`
        : null,
      data.payment_terms
        ? isAm
          ? `Payment Terms / የክፍያ ሁኔታ: ${data.payment_terms}`
          : `Payment Terms: ${data.payment_terms}`
        : null,
      data.notes ? (isAm ? `ማሳሰቢያ: ${data.notes}` : `Notes: ${data.notes}`) : null,
      `Tel: ${companyPhone}`,
    ]
      .filter(Boolean)
      .join("\n");
    copyReceiptText(lines);
  };

  const enStyle = { fontSize: `${enFontSize}px`, lineHeight: 1.3 };
  const amStyle = { fontSize: `${amFontSize}px`, lineHeight: 1.3 };

  const modalContent = (
    <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-2 sm:p-6 bg-slate-900/55 backdrop-blur-[2px] print:bg-white print:p-0">
      <div className="print-modal-content glass-popup w-full max-w-3xl my-auto max-h-[94dvh] flex flex-col bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden print:max-h-none print:border-none print:shadow-none print:w-full print:rounded-none">
        {/* Controls Bar (Hidden during print) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-3.5 sm:p-4 border-b border-slate-200 bg-white shrink-0 print:hidden no-print">
          <div>
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">
              Proforma Invoice / Customer Offer
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAm
                ? `Bilingual EN (${enFontSize}px) + አማርኛ (${amFontSize}px)`
                : "Formal quotation with Unit Price, 15% VAT, and Total Including VAT"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex p-1 rounded-lg bg-slate-100 text-xs font-semibold"
              role="group"
              aria-label="Proforma print language"
            >
              <button
                type="button"
                onClick={() => setPrintLang("en")}
                className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap min-h-[34px] ${
                  printLang === "en"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setPrintLang("am")}
                className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap min-h-[34px] ${
                  printLang === "am"
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                አማርኛ
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 min-h-[36px]">
              <span className="whitespace-nowrap">Size:</span>
              <select
                value={enFontSize}
                onChange={(e) => handleFontSizeChange(Number(e.target.value))}
                aria-label="Proforma font size"
                className="bg-transparent font-semibold text-slate-900 focus:outline-none cursor-pointer"
              >
                {FONT_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {isAm ? `EN ${size}px / AM ${size - 1}px` : `${size}px`}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={handleCopyText}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap min-h-[38px]"
            >
              Copy Offer
            </button>
            <button
              type="button"
              onClick={() => {
                document.body.classList.add("modal-print-active");
                window.focus();
                window.print();
              }}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap min-h-[38px]"
            >
              Print Proforma
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap min-h-[38px]"
            >
              Close
            </button>
          </div>
        </div>

        {/* Printable Document Sheet */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-100/90 print:bg-white print:p-0 print:overflow-visible">
          <div
            id="printable-document-sheet"
            className="printable-document relative isolate overflow-hidden p-6 sm:p-7 bg-white border border-slate-200 rounded-md text-slate-900 print:border-none print:rounded-none print:m-0 print:p-0 shadow-sm print:shadow-none"
          >
            <PdfWatermark text="PROFORMA" />
            <div className="relative z-10 space-y-4">
            {/* Header: Centered Company Name, Phone & Address, TIN */}
            <div className="border-b-2 border-slate-900 pb-3 space-y-2">
              <div className="text-center space-y-1">
                <h1 className="text-2xl sm:text-3xl font-black text-slate-950 uppercase tracking-tight font-serif">
                  {companyName}
                </h1>
                {isAm && companyNameAm && companyNameAm !== companyName && (
                  <p
                    className="font-black text-slate-900"
                    style={{ fontSize: `${Math.max(amFontSize + 5, 17)}px`, lineHeight: 1.25 }}
                  >
                    {companyNameAm}
                  </p>
                )}
                <div className="pt-0.5">
                  <p className="text-slate-900 font-sans font-bold" style={enStyle}>
                    Tel: {companyPhone} · {companyAddress}
                  </p>
                  {isAm && (
                    <p className="text-slate-800 font-sans font-semibold" style={amStyle}>
                      ስልክ: {companyPhone} · {companyAddress}
                    </p>
                  )}
                </div>
                {companyTin && (
                  <div>
                    <p className="text-slate-950 font-mono font-black tracking-wide" style={enStyle}>
                      TIN: {companyTin}
                    </p>
                    {isAm && (
                      <p className="text-slate-800 font-sans font-bold" style={amStyle}>
                        የግብር ከፋይ መለያ (TIN): {companyTin}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-slate-400">
                <div>
                  <span
                    className="font-bold uppercase tracking-wider text-slate-700 font-sans block"
                    style={enStyle}
                  >
                    PRICE QUOTATION / OFFER
                  </span>
                  {isAm && (
                    <span className="font-bold text-slate-700 font-sans block" style={amStyle}>
                      የዋጋ ማቅረቢያ
                    </span>
                  )}
                  <h2
                    className="font-black text-slate-950 font-sans tracking-wider uppercase mt-0.5"
                    style={{ fontSize: `${Math.max(enFontSize + 2, 15)}px`, lineHeight: 1.25 }}
                  >
                    PROFORMA INVOICE
                  </h2>
                </div>
                <p className="text-xl sm:text-2xl font-black text-slate-950 font-mono tracking-tight leading-none">
                  #{data.proforma_no}
                </p>
              </div>
            </div>

            {/* Customer & Date Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 border-b border-slate-400 pb-3">
              <div className="space-y-1">
                <div>
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Offer To / Customer:
                  </span>
                  {isAm && (
                    <span className="font-bold text-slate-600 block" style={amStyle}>
                      የደንበኛው / የድርጅቱ ስም:
                    </span>
                  )}
                </div>
                <p
                  className="font-black text-slate-950"
                  style={{ fontSize: `${enFontSize + 3}px`, lineHeight: 1.25 }}
                >
                  {data.customer_name}
                </p>
                {data.customer_phone && (
                  <div>
                    <p className="text-slate-900 font-bold font-mono" style={enStyle}>
                      Tel: {data.customer_phone}
                    </p>
                    {isAm && (
                      <p className="text-slate-700 font-semibold" style={amStyle}>
                        ስልክ: {data.customer_phone}
                      </p>
                    )}
                  </div>
                )}
                {data.customer_tin && (
                  <div>
                    <p className="text-slate-900 font-bold font-mono" style={enStyle}>
                      TIN: {data.customer_tin}
                    </p>
                    {isAm && (
                      <p className="text-slate-700 font-semibold" style={amStyle}>
                        የግብር ከፋይ መለያ (TIN): {data.customer_tin}
                      </p>
                    )}
                  </div>
                )}
                {data.delivery_location && (
                  <div className="pt-0.5">
                    <p className="text-slate-900 font-semibold" style={enStyle}>
                      <span className="font-bold">Delivery Site:</span> {data.delivery_location}
                    </p>
                    {isAm && (
                      <p className="text-slate-700 font-semibold" style={amStyle}>
                        <span className="font-bold">የመረከቢያ ቦታ:</span> {data.delivery_location}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="sm:text-right print:text-right space-y-1">
                <div>
                  <span className="uppercase font-bold text-slate-700 block" style={enStyle}>
                    Proforma Date:
                  </span>
                  {isAm && (
                    <span className="font-bold text-slate-600 block" style={amStyle}>
                      ቀን:
                    </span>
                  )}
                </div>
                <p className="font-bold text-slate-950" style={enStyle}>
                  {formatGregorianDateWithDay(data.date)}
                </p>
                {isAm ? (
                  <p className="text-slate-800 font-semibold" style={amStyle}>
                    የኢት. ቀን: {formatDateWithDay(data.date)}
                  </p>
                ) : (
                  <p className="text-slate-800 font-semibold" style={amStyle}>
                    EC: {formatDateWithDay(data.date)}
                  </p>
                )}
              </div>
            </div>

            {/* Line Items Table: Description, Qty, Unit Price, VAT 15%, Total Inc. VAT + 1 empty row */}
            <div>
              <table className="w-full text-left border border-slate-900 bg-transparent">
                <thead className="bg-transparent text-slate-950 font-bold border-b-2 border-slate-900">
                  <tr>
                    <th className="py-2 px-2 border-r border-slate-300 align-top">
                      <span className="block uppercase" style={enStyle}>#</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          ተ.ቁ
                        </span>
                      )}
                    </th>
                    <th className="py-2 px-2 border-r border-slate-300 align-top">
                      <span className="block uppercase" style={enStyle}>Description</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          የዕቃው ዓይነት / መግለጫ
                        </span>
                      )}
                    </th>
                    <th className="py-2 px-2 text-center border-r border-slate-300 align-top">
                      <span className="block uppercase" style={enStyle}>Unit</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          መለኪያ
                        </span>
                      )}
                    </th>
                    <th className="py-2 px-2 text-right border-r border-slate-300 align-top">
                      <span className="block uppercase" style={enStyle}>Qty</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          ብዛት
                        </span>
                      )}
                    </th>
                    <th className="py-2 px-2 text-right border-r border-slate-300 align-top">
                      <span className="block uppercase" style={enStyle}>Unit Price</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          የአንዱ ዋጋ
                        </span>
                      )}
                    </th>
                    <th className="py-2 px-2 text-right border-r border-slate-300 align-top">
                      <span className="block uppercase" style={enStyle}>VAT (15%)</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          ተ.እ.ታ (15%)
                        </span>
                      )}
                    </th>
                    <th className="py-2 px-2 text-right align-top">
                      <span className="block uppercase" style={enStyle}>Total (Inc. VAT)</span>
                      {isAm && (
                        <span className="block font-bold text-slate-700 mt-0.5" style={amStyle}>
                          ጠቅላላ (ተ.እ.ታ ጨምሮ)
                        </span>
                      )}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300">
                  {data.items.map((item, idx) => {
                    const normalized = normalizeLegacyHcbDescription(undefined, item.description);
                    const displayDesc =
                      normalized !== item.description.trim() &&
                      /^(10×20×40|15×20×40|20×20×40|HCB 24 CM)$/i.test(normalized)
                        ? normalized.toUpperCase().includes("HCB 24")
                          ? normalized
                          : `HCB ${normalized.slice(0, 2)} (${normalized})`
                        : item.description;
                    const unitEn = item.unit || "Pcs";
                    const unitAm = translateUnitAmharic(unitEn);
                    return (
                      <tr key={item.id || idx}>
                        <td
                          className="py-2 px-2 font-mono font-bold text-slate-900 border-r border-slate-300"
                          style={enStyle}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className="py-2 px-2 font-bold text-slate-950 border-r border-slate-300"
                          style={enStyle}
                        >
                          {displayDesc}
                        </td>
                        <td className="py-2 px-2 text-center text-slate-900 border-r border-slate-300">
                          <span className="block font-semibold" style={enStyle}>
                            {unitEn}
                          </span>
                          {isAm && unitAm !== unitEn && (
                            <span className="block text-slate-700 font-medium" style={amStyle}>
                              {unitAm}
                            </span>
                          )}
                        </td>
                        <td
                          className="py-2 px-2 text-right font-bold tabular-nums text-slate-950 border-r border-slate-300"
                          style={enStyle}
                        >
                          {formatNumber(item.quantity)}
                        </td>
                        <td
                          className="py-2 px-2 text-right tabular-nums text-slate-900 font-semibold border-r border-slate-300"
                          style={enStyle}
                        >
                          {formatCurrency(item.unit_price)}
                        </td>
                        <td
                          className="py-2 px-2 text-right tabular-nums text-slate-900 font-semibold border-r border-slate-300"
                          style={enStyle}
                        >
                          {formatCurrency(item.vat_amount)}
                        </td>
                        <td
                          className="py-2 px-2 text-right font-black tabular-nums text-slate-950"
                          style={enStyle}
                        >
                          {formatCurrency(item.total_inc_vat)}
                        </td>
                      </tr>
                    );
                  })}
                  {/* 1 empty row in Proforma table */}
                  {[0].map((emptyIdx) => (
                    <tr key={`empty-row-${emptyIdx}`} className="h-8">
                      <td className="py-2 px-2 border-r border-slate-300">&nbsp;</td>
                      <td className="py-2 px-2 border-r border-slate-300">&nbsp;</td>
                      <td className="py-2 px-2 border-r border-slate-300">&nbsp;</td>
                      <td className="py-2 px-2 border-r border-slate-300">&nbsp;</td>
                      <td className="py-2 px-2 border-r border-slate-300">&nbsp;</td>
                      <td className="py-2 px-2 border-r border-slate-300">&nbsp;</td>
                      <td className="py-2 px-2">&nbsp;</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals Breakdown Box (No Background Shading) */}
            <div className="flex justify-end">
              <div className="w-full sm:w-96 border border-slate-900 overflow-hidden bg-transparent">
                <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-slate-300 bg-transparent">
                  <div>
                    <span className="block font-semibold text-slate-800" style={enStyle}>
                      Subtotal (Before VAT):
                    </span>
                    {isAm && (
                      <span className="block font-semibold text-slate-700" style={amStyle}>
                        ንዑስ ድምር (ከተ.እ.ታ በፊት):
                      </span>
                    )}
                  </div>
                  <span className="font-bold tabular-nums text-slate-950 whitespace-nowrap" style={enStyle}>
                    {formatCurrency(data.subtotal_excl_vat)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-slate-900 bg-transparent">
                  <div>
                    <span className="block font-semibold text-slate-800" style={enStyle}>
                      VAT (15%):
                    </span>
                    {isAm && (
                      <span className="block font-semibold text-slate-700" style={amStyle}>
                        ተጨማሪ እሴት ታክስ (15%):
                      </span>
                    )}
                  </div>
                  <span className="font-bold tabular-nums text-slate-950 whitespace-nowrap" style={enStyle}>
                    {formatCurrency(data.total_vat_15)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2.5 bg-transparent text-slate-950">
                  <div>
                    <span className="block font-black uppercase" style={enStyle}>
                      Total Amount (Inc. VAT):
                    </span>
                    {isAm && (
                      <span className="block font-bold text-slate-800" style={amStyle}>
                        ጠቅላላ ድምር (ተ.እ.ታ ጨምሮ):
                      </span>
                    )}
                  </div>
                  <span
                    className="font-black tabular-nums whitespace-nowrap"
                    style={{ fontSize: `${enFontSize + 1}px`, lineHeight: 1.25 }}
                  >
                    {formatCurrency(data.grand_total_inc_vat)}
                  </span>
                </div>
              </div>
            </div>

            {/* Terms & Notes (No Background Shading) */}
            {(transportTextEn || data.payment_method || data.account_number || data.payment_terms || data.notes) && (
              <div className="p-3 border border-slate-900 bg-transparent space-y-2">
                {transportTextEn && (
                  <div>
                    <div style={enStyle}>
                      <span className="font-bold text-slate-950">Transport Terms: </span>
                      <span className="text-slate-900 font-medium">{transportTextEn}</span>
                    </div>
                    {isAm && transportTextAm && (
                      <div style={amStyle}>
                        <span className="font-bold text-slate-800">የትራንስፖርት ሁኔታ: </span>
                        <span className="text-slate-800 font-medium">{transportTextAm}</span>
                      </div>
                    )}
                  </div>
                )}
                {data.payment_method && (
                  <div>
                    <div style={enStyle}>
                      <span className="font-bold text-slate-950">Payment Method: </span>
                      <span className="text-slate-900 font-semibold">{data.payment_method}</span>
                    </div>
                    {isAm && (
                      <div style={amStyle}>
                        <span className="font-bold text-slate-800">የክፍያ ዘዴ: </span>
                        <span className="text-slate-800 font-semibold">{paymentMethodAm}</span>
                      </div>
                    )}
                  </div>
                )}
                {data.account_number && (
                  <div>
                    <div style={enStyle}>
                      <span className="font-bold text-slate-950">Account Number: </span>
                      <span className="text-slate-950 font-mono font-bold">{data.account_number}</span>
                    </div>
                    {isAm && (
                      <div style={amStyle}>
                        <span className="font-bold text-slate-800">የባንክ ሂሳብ ቁጥር: </span>
                        <span className="text-slate-900 font-mono font-bold">{data.account_number}</span>
                      </div>
                    )}
                  </div>
                )}
                {data.payment_terms && (
                  <div>
                    <div style={enStyle}>
                      <span className="font-bold text-slate-950">Payment Terms: </span>
                      <span className="text-slate-900">{data.payment_terms}</span>
                    </div>
                    {isAm && (
                      <div style={amStyle}>
                        <span className="font-bold text-slate-800">የክፍያ ሁኔታ: </span>
                        <span className="text-slate-800">{data.payment_terms}</span>
                      </div>
                    )}
                  </div>
                )}
                {data.notes && (
                  <div>
                    {isAm ? (
                      <div style={amStyle}>
                        <span className="font-bold text-slate-950">ማሳሰቢያ: </span>
                        <span className="text-slate-900">{data.notes}</span>
                      </div>
                    ) : (
                      <div style={enStyle}>
                        <span className="font-bold text-slate-950">Notes: </span>
                        <span className="text-slate-900">{data.notes}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Signature Footer (Prepared By only — no customer signature) */}
            <div className="pt-5 border-t-2 border-slate-900 flex justify-start text-slate-800 font-sans">
              <div className="w-72">
                <p className="font-bold text-slate-950 uppercase" style={enStyle}>
                  Prepared By ({companyName})
                </p>
                {isAm && (
                  <p className="font-bold text-slate-800 mt-0.5" style={amStyle}>
                    ያዘጋጀው ({displayCompanyNameAm})
                  </p>
                )}
                <div className="h-9 border-b border-dashed border-slate-600 w-full mt-2" />
                <p className="text-slate-700 mt-1" style={enStyle}>
                  Authorized Signature &amp; Stamp
                </p>
                {isAm && (
                  <p className="text-slate-700" style={amStyle}>
                    የኃላፊ ፊርማ እና የድርጅቱ ማህተም
                  </p>
                )}
              </div>
            </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
