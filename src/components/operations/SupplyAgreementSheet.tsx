import { useData } from "../../context/DataContext";
import type { AgreementFontSize } from "../../types";
import { getCompanyPrintDetails } from "../../lib/constants";
import { formatLetterDate, normalizeAgreementFontSize } from "../../lib/letterUtils";

export interface SupplyAgreementSheetProps {
  contractNo: string;
  dateISO: string;
  fontSize?: AgreementFontSize;
  supplierName?: string;
  supplierAddress?: string;
  supplierCity?: string;
  supplierWoreda?: string;
  supplierHouseNo?: string;
  supplierTin?: string;
  supplierPhone?: string;
  customerName?: string;
  customerAddress?: string;
  customerCity?: string;
  customerWoreda?: string;
  customerHouseNo?: string;
  customerTin?: string;
  customerPhone?: string;
  priceHcb10?: string;
  priceHcb15?: string;
  priceHcb20?: string;
  priceHcb24?: string;
  transportIncluded?: boolean;
  transportExcluded?: boolean;
  paymentBlockQty?: string;
  paymentTermOption?: string;
  paymentTermCustom?: string;
  deliveryLocation?: string;
  section5CustomEnabled?: boolean;
  section5CustomText?: string;
  pageNumberLabel?: string;
  className?: string;
}

function formatPriceCell(raw?: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "0 ብር";
  const num = Number(trimmed);
  if (!Number.isNaN(num) && num > 0) {
    return `${num.toLocaleString("en-US", {
      minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
      maximumFractionDigits: 2,
    })} ብር`;
  }
  if (num === 0) return "0 ብር";
  return trimmed;
}

function isHiddenZeroPrice(raw?: string): boolean {
  const trimmed = (raw || "").trim();
  if (!trimmed) return true;
  const num = Number(trimmed);
  return !Number.isNaN(num) && num <= 0;
}

function formatInlineBlank(val: string | undefined, fallbackDots: string): string {
  const clean = (val || "").trim();
  return clean || fallbackDots;
}

export function SupplyAgreementSheet({
  contractNo,
  dateISO,
  fontSize = 12,
  supplierName,
  supplierAddress,
  supplierCity,
  supplierWoreda,
  supplierHouseNo,
  supplierTin,
  supplierPhone,
  customerName = "",
  customerAddress = "",
  customerCity = "",
  customerWoreda = "",
  customerHouseNo = "",
  customerTin = "",
  customerPhone = "",
  priceHcb10 = "",
  priceHcb15 = "",
  priceHcb20 = "",
  priceHcb24 = "",
  transportIncluded = false,
  transportExcluded = false,
  paymentBlockQty = "",
  paymentTermOption = "1 month",
  paymentTermCustom = "",
  deliveryLocation = "",
  section5CustomEnabled = false,
  section5CustomText = "",
  pageNumberLabel,
  className = "",
}: SupplyAgreementSheetProps) {
  const { company } = useData();
  const {
    name: companyName,
    nameAm: companyNameAm,
    phone: companyPhone,
    tin: companyTin,
    subcity: companySubcity,
    woreda: companyWoreda,
    houseNo: companyHouseNo,
  } = getCompanyPrintDetails(company);

  const normalizedFontSize = normalizeAgreementFontSize(fontSize);
  const bodySizeClass: Record<AgreementFontSize, string> = {
    12: "text-[12px]",
    14: "text-[14px]",
    16: "text-[16px]",
    18: "text-[18px]",
  };
  const headingSizeClass: Record<AgreementFontSize, string> = {
    12: "text-[13px]",
    14: "text-[15px]",
    16: "text-[17px]",
    18: "text-[19px]",
  };
  const titleSizeClass: Record<AgreementFontSize, string> = {
    12: "text-[18px]",
    14: "text-[20px]",
    16: "text-[22px]",
    18: "text-[24px]",
  };
  const bClass = bodySizeClass[normalizedFontSize];
  const hClass = headingSizeClass[normalizedFontSize];
  const tClass = titleSizeClass[normalizedFontSize];

  const defaultSupplierName = (companyNameAm || companyName || "Hollow Concrete Block Factory").trim();
  const resolvedSupplierName =
    supplierName !== undefined ? supplierName.trim() || defaultSupplierName : defaultSupplierName;
  const resolvedSupplierAddress =
    supplierAddress !== undefined ? supplierAddress.trim() : (company?.address || "").trim();
  const resolvedSupplierCity =
    supplierCity !== undefined ? supplierCity.trim() : companySubcity;
  const resolvedSupplierWoreda =
    supplierWoreda !== undefined ? supplierWoreda.trim() : companyWoreda;
  const resolvedSupplierHouseNo =
    supplierHouseNo !== undefined ? supplierHouseNo.trim() : companyHouseNo;
  const resolvedSupplierTin =
    supplierTin !== undefined ? supplierTin.trim() : companyTin;
  const resolvedSupplierPhone =
    supplierPhone !== undefined ? supplierPhone.trim() : companyPhone;

  const formattedDate = dateISO ? formatLetterDate(dateISO, "am") : "";
  const cleanCustomer = customerName.trim();
  const cleanPaymentBlockQty = paymentBlockQty.trim();
  const cleanDeliveryLocation = deliveryLocation.trim();

  const hcbRows = [
    { label: "ብሎኬት ባለ 10", price: priceHcb10 },
    { label: "ብሎኬት ባለ 15", price: priceHcb15 },
    { label: "ብሎኬት ባለ 20", price: priceHcb20 },
    { label: "ብሎኬት ባለ 24", price: priceHcb24 },
  ].filter((row) => !isHiddenZeroPrice(row.price));

  const paymentTermAm = (() => {
    if (paymentTermOption === "custom") {
      return paymentTermCustom.trim() || "____________________ ጊዜ ውስጥ";
    }
    switch (paymentTermOption) {
      case "1 week":
        return "በ1 ሳምንት ጊዜ ውስጥ";
      case "15 days":
        return "በ15 ቀናት ጊዜ ውስጥ";
      case "20 days":
        return "በ20 ቀናት ጊዜ ውስጥ";
      case "1 month":
      default:
        return "ከ1 ወር ባልበለጠ ጊዜ ውስጥ";
    }
  })();

  return (
    <div
      className={`printable-letter-page mx-auto w-full max-w-[740px] bg-white text-slate-950 border border-slate-300 px-7 py-6 sm:px-9 sm:py-7 min-h-[268mm] print:min-h-[268mm] print:p-6 flex flex-col justify-between shadow-none ${className}`}
    >
      <div className={`space-y-3 leading-[1.45] text-slate-950 ${bClass}`}>
        {/* Top Ref & Date + Centered Agreement Title (no separating line) */}
        <div className="space-y-1.5 pb-1">
          <div className="flex justify-end">
            <div className={`text-right space-y-0.5 ${bClass}`}>
              <div>
                <span className="font-bold">የውል ቁጥር፦ </span>
                <span className="font-mono font-bold">
                  {contractNo.trim() || "____________________"}
                </span>
              </div>
              <div>
                <span className="font-bold">የውል ቀን፦ </span>
                <span className="font-semibold">
                  {formattedDate || "____________________"}
                </span>
              </div>
            </div>
          </div>

          <h3 className={`text-center font-black text-slate-950 underline underline-offset-4 ${tClass}`}>
            የብሎኬት (HCB) አቅርቦት ውል
          </h3>
        </div>

        {/* 1. Parties */}
        <section className="space-y-1.5 pt-0.5">
          <h4 className={`font-black text-slate-950 ${hClass}`}>1. የውሉ ተዋዋይ ወገኖች</h4>
          <div className={`grid grid-cols-2 gap-3 border border-slate-400 p-2.5 ${bClass}`}>
            <div className="space-y-1 pr-2 border-r border-slate-300">
              <div>
                <span className="font-bold">አቅራቢ፦ </span>
                <span className="font-bold">{resolvedSupplierName}</span>
              </div>
              <div className="leading-relaxed">
                <span className="font-bold">አድራሻ፦ </span>
                <span>{formatInlineBlank(resolvedSupplierAddress, "------")}</span>{" "}
                <span className="font-bold">ክ/ከተማ፦ </span>
                <span>{formatInlineBlank(resolvedSupplierCity, "------")}</span>{" "}
                <span className="font-bold">ወረዳ፦ </span>
                <span>{formatInlineBlank(resolvedSupplierWoreda, "----")}</span>{" "}
                <span className="font-bold">የቤ.ቁ፦ </span>
                <span>{formatInlineBlank(resolvedSupplierHouseNo, "-----")}</span>
              </div>
              <div>
                <span className="font-bold">TIN፦ </span>
                <span className="font-mono font-semibold">
                  {formatInlineBlank(resolvedSupplierTin, "____________________")}
                </span>
              </div>
              <div>
                <span className="font-bold">ስልክ ቁጥር፦ </span>
                <span className="font-mono font-semibold">
                  {formatInlineBlank(resolvedSupplierPhone, "____________________")}
                </span>
              </div>
            </div>

            <div className="space-y-1 pl-1">
              <div>
                <span className="font-bold">ገዢ፦ </span>
                <span className="font-bold">
                  {cleanCustomer || "__________________________________"}
                </span>
              </div>
              <div className="leading-relaxed">
                <span className="font-bold">አድራሻ፦ </span>
                <span>{formatInlineBlank(customerAddress, "------")}</span>{" "}
                <span className="font-bold">ክ/ከተማ፦ </span>
                <span>{formatInlineBlank(customerCity, "------")}</span>{" "}
                <span className="font-bold">ወረዳ፦ </span>
                <span>{formatInlineBlank(customerWoreda, "----")}</span>{" "}
                <span className="font-bold">የቤ.ቁ፦ </span>
                <span>{formatInlineBlank(customerHouseNo, "-----")}</span>
              </div>
              <div>
                <span className="font-bold">TIN፦ </span>
                <span className="font-mono font-semibold">
                  {formatInlineBlank(customerTin, "____________________")}
                </span>
              </div>
              <div>
                <span className="font-bold">ስልክ ቁጥር፦ </span>
                <span className="font-mono font-semibold">
                  {formatInlineBlank(customerPhone, "____________________")}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Product Type & Price */}
        <section className="space-y-1.5">
          <h4 className={`font-black text-slate-950 ${hClass}`}>2. የምርት አይነትና ዋጋ</h4>
          <p>
            አቅራቢው ከታች የተጠቀሱትን የሆሎው ብሎኬት (HCB) ምርቶች ለገዢው ለማቅረብ፣ ገዢውም ለመግዛት ተስማምተዋል።
          </p>
          {hcbRows.length > 0 && (
            <table className={`w-full max-w-md border border-slate-900 border-collapse ${bClass}`}>
              <thead>
                <tr className="border-b-2 border-slate-900 font-black text-left">
                  <th className="py-1 px-3 border-r border-slate-400 w-3/5">የብሎኬት ዓይነት</th>
                  <th className="py-1 px-3 text-right w-2/5">የአንዱ ዋጋ (ብር)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-400">
                {hcbRows.map((row) => (
                  <tr key={row.label}>
                    <td className="py-1 px-3 border-r border-slate-400 font-bold">{row.label}</td>
                    <td className="py-1 px-3 text-right font-bold tabular-nums">
                      {formatPriceCell(row.price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="space-y-0.5 pt-0.5 font-bold text-slate-900">
            <p>
              ማሳሰቢያ፦ ከላይ የተጠቀሱት የአንዱ ብሎኬት ዋጋዎች 15% የተጨማሪ እሴት ታክስ (VAT) ያካተቱ ናቸው።
            </p>
            <p>
              እንዲሁም ከላይ የተሰጠው ዋጋ እንደ ወቅታዊ የገበያ ሁኔታ በማንኛውም ጊዜ ሊለወጥ ይችላል።
            </p>
          </div>
        </section>

        {/* 3. Product Quality & Supply */}
        <section className="space-y-0.5">
          <h4 className={`font-black text-slate-950 ${hClass}`}>3. የምርት ጥራትና አቅርቦት</h4>
          <p className="text-justify">
            አቅራቢው በተስማሙበት የጥራት ደረጃ መሠረት ብሎኬቶችን ያቀርባል። ገዢው በሚረከብበት ጊዜ የምርቱን ብዛትና ሁኔታ የማረጋገጥ ኃላፊነት አለበት።
          </p>
        </section>

        {/* 4. Transportation Cost */}
        <section className="space-y-1.5">
          <h4 className={`font-black text-slate-950 ${hClass}`}>4. የማጓጓዣ ወጪ</h4>
          <div className="space-y-1">
            {transportIncluded ? (
              <p className="text-justify font-semibold">
                የብሎኬት ዋጋ የማጓጓዣ ወጪን ያካተተ በመሆኑ አቅራቢው ምርቱን ከመረከቢያ ቦታው ድረስ በራሱ የትራንስፖርት ወጪ የሚያቀርብ ይሆናል።
              </p>
            ) : transportExcluded ? (
              <p className="text-justify font-semibold">
                የብሎኬት ዋጋ የማጓጓዣ ወጪን የማያካትት በመሆኑ የማጓጓዣ ወጪው በገዢው ወጪ የሚሸፈን ይሆናል።
              </p>
            ) : (
              <p className="text-justify">
                የብሎኬት ዋጋ ማጓጓዣን ያካተተ ወይም ያላካተተ ሊሆን ይችላል። የማጓጓዣ ወጪ በዋጋው ውስጥ መካተቱ ወይም አለመካተቱ በሁለቱም ወገኖች በሚስማሙበት መሠረት ይወሰናል።
              </p>
            )}
            {cleanDeliveryLocation && (
              <div className="pt-0.5 font-bold">
                <span>የመረከቢያ ቦታ፦ </span>
                <span className="font-semibold underline underline-offset-4">{cleanDeliveryLocation}</span>
              </div>
            )}
          </div>
        </section>

        {/* 5. Payment Terms */}
        <section className="space-y-1">
          <h4 className={`font-black text-slate-950 ${hClass}`}>5. የክፍያ ሁኔታ</h4>
          {section5CustomEnabled && section5CustomText?.trim() ? (
            <p className="text-justify whitespace-pre-wrap">
              {section5CustomText.trim()}
            </p>
          ) : paymentTermOption === "before_delivery" ? (
            <>
              <p className="text-justify">
                ገዢው ለተጠየቀው የብሎኬት ምርት በሙሉ ክፍያውን ከመረከቡ በፊት (በቅድሚያ) ይፈጽማል። አቅራቢውም ክፍያው እንደተፈጸመ የተጠየቀውን ምርት ያቀርባል።
              </p>
              <p>
                ተፈጻሚ ሆኑ ታክሶችና ተቀናሽ ግብሮች በኢትዮጵያ የግብር ሕግ መሠረት ይፈጸማሉ።
              </p>
            </>
          ) : (
            <>
              <p className="text-justify">
                አቅራቢው{" "}
                <span className="font-mono font-bold underline underline-offset-4 px-1">
                  {cleanPaymentBlockQty || "________"}
                </span>{" "}
                ብዛት ያለው ብሎኬት አቅርቦ ህጋዊ ደረሰኝ ካቀረበ በኋላ ገዢው ክፍያውን {paymentTermAm} ይፈጽማል።
              </p>
              <p>
                ተፈጻሚ ሆኑ ታክሶችና ተቀናሽ ግብሮች በኢትዮጵያ የግብር ሕግ መሠረት ይፈጸማሉ።
              </p>
            </>
          )}
        </section>

        {/* 6. Effectiveness & Termination */}
        <section className="space-y-0.5">
          <h4 className={`font-black text-slate-950 ${hClass}`}>6. የውሉ ተፈጻሚነትና ማቋረጥ</h4>
          <p className="text-justify">
            ይህ ውል በሁለቱም ወገኖች ከተፈረመበት ቀን ጀምሮ ተፈጻሚ ይሆናል። በውሉ ላይ የሚደረግ ማንኛውም ማሻሻያ በጽሑፍ እና በሁለቱም ወገኖች ስምምነት ይደረጋል። ውሉ በጽሑፍ ማሳወቂያ ሊቋረጥ ይችላል፤ ከማቋረጡ በፊት የተፈጠሩ የክፍያና ሌሎች ግዴታዎች ግን መፈጸም አለባቸው።
          </p>
        </section>

        {/* 7. Signatures */}
        <section className="space-y-2 pt-1">
          <h4 className={`font-black text-slate-950 ${hClass}`}>7. የሁለቱም ወገኖች ፊርማ</h4>
          <div className={`grid grid-cols-2 gap-6 ${bClass}`}>
            <div className="space-y-2">
              <div>
                <p className="font-black text-slate-950">አቅራቢ</p>
                <p className="font-bold text-slate-900">{resolvedSupplierName}</p>
              </div>
              <p>ፊርማ፦ _______________________________</p>
              <p>ቀን፦ ________________________________</p>
              <p>የድርጅት ማህተም፦ ____________________</p>
            </div>
            <div className="space-y-2">
              <div>
                <p className="font-black text-slate-950">ገዢ</p>
                <p className="font-bold text-slate-900">
                  {cleanCustomer || "________________________________"}
                </p>
              </div>
              <p>ፊርማ፦ _______________________________</p>
              <p>ቀን፦ ________________________________</p>
              <p>የድርጅት ማህተም፦ ____________________</p>
            </div>
          </div>
        </section>
      </div>

      {pageNumberLabel && (
        <div className="mt-auto pt-2 text-right text-[11px] font-semibold text-slate-600">
          {pageNumberLabel}
        </div>
      )}
    </div>
  );
}
