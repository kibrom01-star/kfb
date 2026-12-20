import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { AgreementFontSize, SupplyAgreement } from "../../types";
import { SupplyAgreementSheet } from "./SupplyAgreementSheet";
import {
  AGREEMENT_FONT_SIZE_OPTIONS,
  formatLetterDate,
  normalizeAgreementFontSize,
} from "../../lib/letterUtils";

interface SupplyAgreementModalProps {
  agreement: SupplyAgreement;
  onUpdateFontSize?: (agreementId: string, nextSize: AgreementFontSize) => void;
  onClose: () => void;
}

export function SupplyAgreementModal({
  agreement,
  onUpdateFontSize,
  onClose,
}: SupplyAgreementModalProps) {
  const [fontSize, setFontSize] = useState<AgreementFontSize>(() =>
    normalizeAgreementFontSize(agreement.font_size)
  );

  useEffect(() => {
    setFontSize(normalizeAgreementFontSize(agreement.font_size));
  }, [agreement.id, agreement.font_size]);

  useEffect(() => {
    document.body.classList.add("modal-print-active");
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, []);

  const modalContent = (
    <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-6 bg-black/60 print:bg-white print:p-0">
      <div className="print-modal-content glass-popup w-full max-w-4xl my-auto max-h-[92vh] flex flex-col bg-white text-slate-900 rounded border border-slate-400 overflow-hidden print:max-h-none print:border-none print:shadow-none print:w-full print:max-w-full">
        {/* Controls Bar (Hidden during print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:p-4 border-b border-slate-300 bg-slate-100 shrink-0 print:hidden no-print">
          <div>
            <h3 className="text-sm font-black uppercase text-slate-900 tracking-tight">
              የብሎኬት (HCB) አቅርቦት ውል · Supply Agreement Preview
            </h3>
            <p className="text-xs text-slate-600 font-mono">
              {agreement.contract_no} · {formatLetterDate(agreement.date, "am")}
              {agreement.customer_name ? ` · ${agreement.customer_name}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <label className="font-bold text-slate-700">Font:</label>
              <select
                value={fontSize}
                onChange={(e) => {
                  const next = normalizeAgreementFontSize(e.target.value);
                  setFontSize(next);
                  onUpdateFontSize?.(agreement.id, next);
                }}
                className="app-input h-7 w-28 text-xs font-bold bg-white"
              >
                {AGREEMENT_FONT_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                document.body.classList.add("modal-print-active");
                window.focus();
                window.print();
              }}
              className="px-3 py-1.5 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold cursor-pointer"
            >
              Print Agreement
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>

        {/* Printable A4 Agreement Sheet */}
        <div className="relative p-4 sm:p-6 overflow-y-auto flex-1 print:p-0 print:overflow-visible bg-slate-200 print:bg-white">
          <SupplyAgreementSheet
            contractNo={agreement.contract_no}
            dateISO={agreement.date}
            fontSize={fontSize}
            supplierName={agreement.supplier_name}
            supplierAddress={agreement.supplier_address}
            supplierCity={agreement.supplier_city}
            supplierWoreda={agreement.supplier_woreda}
            supplierHouseNo={agreement.supplier_house_no}
            supplierTin={agreement.supplier_tin}
            supplierPhone={agreement.supplier_phone}
            customerName={agreement.customer_name}
            customerAddress={agreement.customer_address}
            customerCity={agreement.customer_city}
            customerWoreda={agreement.customer_woreda}
            customerHouseNo={agreement.customer_house_no}
            customerTin={agreement.customer_tin}
            customerPhone={agreement.customer_phone}
            priceHcb10={agreement.price_hcb_10}
            priceHcb15={agreement.price_hcb_15}
            priceHcb20={agreement.price_hcb_20}
            priceHcb24={agreement.price_hcb_24}
            transportIncluded={agreement.transport_included}
            transportExcluded={agreement.transport_excluded}
            paymentBlockQty={agreement.payment_block_qty}
            paymentTermOption={agreement.payment_term_option}
            paymentTermCustom={agreement.payment_term_custom}
            deliveryLocation={agreement.delivery_location}
            section5CustomEnabled={agreement.section_5_custom_enabled}
            section5CustomText={agreement.section_5_custom_text}
          />
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
