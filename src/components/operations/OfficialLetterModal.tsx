import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useData } from "../../context/DataContext";
import type { LetterFontSize, LetterLanguage, OfficialLetter } from "../../types";
import { getCompanyPrintDetails } from "../../lib/constants";
import {
  LETTER_FONT_SIZE_CLASSES,
  LETTER_FONT_SIZE_OPTIONS,
  SUPPLY_AGREEMENTS_STORAGE_KEY,
  formatLetterDate,
  getNextAgreementContractNo,
  normalizeFontSize,
  splitLetterParagraphs,
  switchRefNoLanguage,
  tokenizeParagraphForSplit,
} from "../../lib/letterUtils";
import { SupplyAgreementSheet } from "./SupplyAgreementSheet";
import type { SupplyAgreement } from "../../types";

interface OfficialLetterModalProps {
  letter: OfficialLetter;
  onUpdateFontSize: (letterId: string, fontSize: LetterFontSize) => void;
  onClose: () => void;
}

interface LetterPageData {
  blocks: string[];
  showClosing: boolean;
}

export function OfficialLetterModal({
  letter,
  onUpdateFontSize,
  onClose,
}: OfficialLetterModalProps) {
  const { company, hcbTypes = [] } = useData();
  const {
    name: companyName,
    nameAm: companyNameAm,
    phone: companyPhone,
    email: companyEmail,
    address: companyAddress,
    subcity: companySubcity,
    woreda: companyWoreda,
    houseNo: companyHouseNo,
    tin: companyTin,
  } = getCompanyPrintDetails(company);

  useEffect(() => {
    document.body.classList.add("modal-print-active");
    return () => {
      document.body.classList.remove("modal-print-active");
    };
  }, []);

  const isBlank = Boolean(letter.is_blank);
  const [blankLang, setBlankLang] = useState<LetterLanguage>(letter.language);
  const [blankRefNo, setBlankRefNo] = useState<string>(letter.ref_no || "");
  const [blankDateISO, setBlankDateISO] = useState<string>(letter.date || "");
  const [leaveRefEmpty, setLeaveRefEmpty] = useState<boolean>(false);
  const [leaveDateEmpty, setLeaveDateEmpty] = useState<boolean>(false);

  const getDefaultHcbPrice = (sizeCode: string) => {
    const match = hcbTypes.find((h) => h.code.toUpperCase().includes(sizeCode));
    return match ? String(match.default_price ?? 0) : "";
  };

  const [attachAgreement, setAttachAgreement] = useState<boolean>(false);
  const [agSupplierAddress, setAgSupplierAddress] = useState<string>(() => (company?.address || "").trim());
  const [agSupplierCity, setAgSupplierCity] = useState<string>(() => companySubcity);
  const [agSupplierWoreda, setAgSupplierWoreda] = useState<string>(() => companyWoreda);
  const [agSupplierHouseNo, setAgSupplierHouseNo] = useState<string>(() => companyHouseNo);
  const [agSupplierTin, setAgSupplierTin] = useState<string>(() => companyTin);
  const [agSupplierPhone, setAgSupplierPhone] = useState<string>(() => companyPhone);

  const [agCustomerName, setAgCustomerName] = useState<string>(
    () => letter.recipient_organization || letter.recipient_name || ""
  );
  const [agCustomerAddress, setAgCustomerAddress] = useState<string>(
    () => letter.recipient_address || ""
  );
  const [agCustomerCity, setAgCustomerCity] = useState<string>("");
  const [agCustomerWoreda, setAgCustomerWoreda] = useState<string>("");
  const [agCustomerHouseNo, setAgCustomerHouseNo] = useState<string>("");
  const [agCustomerTin, setAgCustomerTin] = useState<string>("");
  const [agCustomerPhone, setAgCustomerPhone] = useState<string>("");

  const [agPrice10, setAgPrice10] = useState<string>(() => getDefaultHcbPrice("10"));
  const [agPrice15, setAgPrice15] = useState<string>(() => getDefaultHcbPrice("15"));
  const [agPrice20, setAgPrice20] = useState<string>(() => getDefaultHcbPrice("20"));
  const [agPrice24, setAgPrice24] = useState<string>(() => getDefaultHcbPrice("24"));
  const [agTransportIncluded, setAgTransportIncluded] = useState<boolean>(false);
  const [agTransportExcluded, setAgTransportExcluded] = useState<boolean>(false);
  const [agPaymentBlockQty, setAgPaymentBlockQty] = useState<string>("");

  const autoContractNo = useMemo(() => {
    try {
      const raw = localStorage.getItem(SUPPLY_AGREEMENTS_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as SupplyAgreement[]) : [];
      return getNextAgreementContractNo(Array.isArray(parsed) ? parsed : [], letter.date);
    } catch {
      return getNextAgreementContractNo([], letter.date);
    }
  }, [letter.date]);

  const effectiveLang: LetterLanguage = isBlank ? blankLang : letter.language;
  const isAm = effectiveLang === "am";
  const fontSize = normalizeFontSize(letter.font_size);
  const bodyFontClass = LETTER_FONT_SIZE_CLASSES[fontSize];
  const effectiveRefNo = isBlank ? (leaveRefEmpty ? "" : blankRefNo.trim()) : letter.ref_no;
  const effectiveDateISO = isBlank ? (leaveDateEmpty ? "" : blankDateISO) : letter.date;
  const formattedDate = effectiveDateISO ? formatLetterDate(effectiveDateISO, effectiveLang) : "";

  const paragraphs = useMemo(() => {
    if (isBlank) return [];
    const parsed = splitLetterParagraphs(letter.body);
    if (parsed.length > 0) return parsed;
    return letter.body.trim() ? [letter.body.trim()] : [];
  }, [isBlank, letter.body]);

  const [pages, setPages] = useState<LetterPageData[]>(() => [
    { blocks: paragraphs, showClosing: !isBlank },
  ]);

  // Measurement refs for exact DOM-based pagination
  const innerSheetMeasureRef = useRef<HTMLDivElement>(null);
  const headerMeasureRef = useRef<HTMLDivElement>(null);
  const page1TopMeasureRef = useRef<HTMLDivElement>(null);
  const contTopMeasureRef = useRef<HTMLDivElement>(null);
  const footerMeasureRef = useRef<HTMLDivElement>(null);
  const probeContainerRef = useRef<HTMLDivElement>(null);

  const paginateLetter = () => {
    const innerEl = innerSheetMeasureRef.current;
    const headerEl = headerMeasureRef.current;
    const p1TopEl = page1TopMeasureRef.current;
    const contTopEl = contTopMeasureRef.current;
    const footerEl = footerMeasureRef.current;
    const probeEl = probeContainerRef.current;

    if (!innerEl || !headerEl || !p1TopEl || !contTopEl || !footerEl || !probeEl) {
      setPages([{ blocks: paragraphs, showClosing: true }]);
      return;
    }

    const totalInnerH = innerEl.clientHeight;
    const headerH = headerEl.offsetHeight;
    const p1TopH = p1TopEl.offsetHeight;
    const contTopH = contTopEl.offsetHeight;
    const footerH = footerEl.offsetHeight;

    // Leave a safe 16px breathing margin above page indicator + footer
    const safetyGap = 16;
    const p1MaxBodyH = Math.max(120, totalInnerH - headerH - p1TopH - footerH - safetyGap);
    const contMaxBodyH = Math.max(120, totalInnerH - headerH - contTopH - footerH - safetyGap);

    const measureContentHeight = (blocks: string[], includeClosing: boolean): number => {
      probeEl.innerHTML = "";

      if (blocks.length > 0) {
        const bodyDiv = document.createElement("div");
        bodyDiv.className = "space-y-3.5 text-justify leading-relaxed";
        for (const text of blocks) {
          const p = document.createElement("p");
          p.className = "whitespace-pre-line";
          p.textContent = text;
          bodyDiv.appendChild(p);
        }
        probeEl.appendChild(bodyDiv);
      }

      if (includeClosing && letter.closing) {
        const closingP = document.createElement("p");
        closingP.className = "pt-4 font-semibold";
        closingP.textContent = letter.closing;
        probeEl.appendChild(closingP);
      }

      return probeEl.offsetHeight;
    };

    const measureSingleLineHeight = (): number => {
      probeEl.innerHTML = "";
      const p = document.createElement("p");
      p.className = "leading-relaxed";
      p.textContent = "A";
      probeEl.appendChild(p);
      return Math.max(16, p.offsetHeight);
    };

    const lineH = measureSingleLineHeight();
    const minFragmentHeight = lineH * 1.85; // Require at least ~2 lines to avoid orphan fragments

    if (isBlank || paragraphs.length === 0) {
      setPages([{ blocks: [], showClosing: !isBlank }]);
      return;
    }

    const computedPages: LetterPageData[] = [];
    let currentBlocks: string[] = [];
    let queue = [...paragraphs];
    let safetyCounter = 0;

    const getCurrentMaxH = () => (computedPages.length === 0 ? p1MaxBodyH : contMaxBodyH);

    while (queue.length > 0 && safetyCounter < 100) {
      safetyCounter++;
      const nextPara = queue.shift()!;
      const maxH = getCurrentMaxH();

      const candidate = [...currentBlocks, nextPara];
      if (measureContentHeight(candidate, false) <= maxH) {
        currentBlocks = candidate;
        continue;
      }

      // Doesn't fit completely on current page; try word-boundary split
      const tokens = tokenizeParagraphForSplit(nextPara);
      if (tokens.length > 1) {
        let low = 1;
        let high = tokens.length - 1;
        let bestK = 0;

        while (low <= high) {
          const mid = Math.floor((low + high) / 2);
          const chunk = tokens.slice(0, mid).join("").trimEnd();
          if (measureContentHeight([...currentBlocks, chunk], false) <= maxH) {
            bestK = mid;
            low = mid + 1;
          } else {
            high = mid - 1;
          }
        }

        // Prevent leaving a 1-line orphan at the start of next page by pulling back a bit if needed
        if (bestK > 1 && bestK < tokens.length) {
          let chosenK = bestK;
          let chunk1 = tokens.slice(0, chosenK).join("").trimEnd();
          let chunk2 = tokens.slice(chosenK).join("").trimStart();
          let frag1H = measureContentHeight([chunk1], false);
          let frag2H = measureContentHeight([chunk2], false);

          // If remainder is tiny (< 2 lines), try adjusting chosenK down so remainder gets >= 2 lines
          if (frag2H < minFragmentHeight && chosenK > 2) {
            for (let kTry = chosenK - 1; kTry >= 1; kTry--) {
              const c1 = tokens.slice(0, kTry).join("").trimEnd();
              const c2 = tokens.slice(kTry).join("").trimStart();
              const h1 = measureContentHeight([c1], false);
              const h2 = measureContentHeight([c2], false);
              if (h2 >= minFragmentHeight && (h1 >= minFragmentHeight || currentBlocks.length === 0)) {
                chosenK = kTry;
                chunk1 = c1;
                chunk2 = c2;
                frag1H = h1;
                frag2H = h2;
                break;
              }
            }
          }

          const canKeepChunk1Here =
            currentBlocks.length === 0 ||
            (frag1H >= minFragmentHeight && frag2H >= minFragmentHeight);

          if (canKeepChunk1Here && chunk1 && chunk2) {
            currentBlocks.push(chunk1);
            computedPages.push({ blocks: currentBlocks, showClosing: false });
            currentBlocks = [];
            queue.unshift(chunk2);
            continue;
          }
        }
      }

      // If we reach here and currentBlocks has content, push currentBlocks as a page and retry nextPara on fresh page
      if (currentBlocks.length > 0) {
        computedPages.push({ blocks: currentBlocks, showClosing: false });
        currentBlocks = [];
        queue.unshift(nextPara);
      } else {
        // Single indivisible token taller than page — place it directly to avoid infinite loop
        computedPages.push({ blocks: [nextPara], showClosing: false });
      }
    }

    // Handle closing signoff on the final page without overflowing or leaving closing completely orphaned
    if (currentBlocks.length > 0 || computedPages.length === 0) {
      const finalMaxH = computedPages.length === 0 ? p1MaxBodyH : contMaxBodyH;
      if (
        !letter.closing ||
        measureContentHeight(currentBlocks, true) <= finalMaxH
      ) {
        computedPages.push({ blocks: currentBlocks, showClosing: true });
      } else if (currentBlocks.length > 1) {
        // Pull the last paragraph onto a new final page together with the closing
        const lastBlock = currentBlocks.pop()!;
        computedPages.push({ blocks: currentBlocks, showClosing: false });
        computedPages.push({ blocks: [lastBlock], showClosing: true });
      } else if (currentBlocks.length === 1) {
        // Try splitting the final single paragraph so closing is accompanied by at least 2 lines of text
        const onlyBlock = currentBlocks[0];
        const tokens = tokenizeParagraphForSplit(onlyBlock);
        let splitDone = false;
        if (tokens.length >= 6) {
          for (let k = Math.floor(tokens.length * 0.75); k >= 2; k--) {
            const c1 = tokens.slice(0, k).join("").trimEnd();
            const c2 = tokens.slice(k).join("").trimStart();
            if (
              measureContentHeight([c1], false) <= finalMaxH &&
              measureContentHeight([c1], false) >= minFragmentHeight &&
              measureContentHeight([c2], false) >= minFragmentHeight &&
              measureContentHeight([c2], true) <= contMaxBodyH
            ) {
              computedPages.push({ blocks: [c1], showClosing: false });
              computedPages.push({ blocks: [c2], showClosing: true });
              splitDone = true;
              break;
            }
          }
        }
        if (!splitDone) {
          computedPages.push({ blocks: currentBlocks, showClosing: false });
          computedPages.push({ blocks: [], showClosing: true });
        }
      } else {
        computedPages.push({ blocks: [], showClosing: true });
      }
    } else if (computedPages.length > 0) {
      // Check if closing fits on last pushed page
      const lastPage = computedPages[computedPages.length - 1];
      const lastMaxH = computedPages.length === 1 ? p1MaxBodyH : contMaxBodyH;
      if (!letter.closing || measureContentHeight(lastPage.blocks, true) <= lastMaxH) {
        lastPage.showClosing = true;
      } else {
        computedPages.push({ blocks: [], showClosing: true });
      }
    }

    probeEl.innerHTML = "";
    setPages(computedPages);
  };

  useLayoutEffect(() => {
    paginateLetter();
    // Re-measure on window resize so screen preview stays synced
    const handleResize = () => paginateLetter();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [
    isBlank,
    paragraphs,
    fontSize,
    effectiveLang,
    letter.subject,
    letter.salutation,
    letter.closing,
    letter.recipient_name,
    letter.recipient_organization,
    letter.recipient_address,
    effectiveRefNo,
    effectiveDateISO,
    companyName,
    companyNameAm,
    companyPhone,
    companyEmail,
    companyAddress,
  ]);

  const totalLetterPages = pages.length;
  const totalPages = totalLetterPages + (attachAgreement ? 1 : 0);

  const renderCompanyHeader = () => (
    <header className="border-b-2 border-slate-900 pb-4 text-center space-y-1 min-h-[3.25rem]">
      {companyNameAm && (
        <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight leading-snug">
          {companyNameAm}
        </h1>
      )}
      {companyName && (
        <h2 className="text-lg sm:text-xl font-black text-slate-950 uppercase tracking-wide font-serif">
          {companyName}
        </h2>
      )}
    </header>
  );

  const renderPage1Top = () => (
    <div className="mt-5 space-y-5">
      {/* Reference Number & Date (Right-aligned) */}
      <div className="flex justify-end">
        <div className={`text-right space-y-1.5 ${bodyFontClass} text-slate-950`}>
          <div>
            <span className="font-bold">{isAm ? "መ.ቁ፡ " : "Ref No: "}</span>
            {effectiveRefNo ? (
              <span className="font-semibold">{effectiveRefNo}</span>
            ) : (
              <span className="inline-block w-36 border-b border-slate-700 align-baseline" />
            )}
          </div>
          <div>
            <span className="font-bold">{isAm ? "ቀን፡ " : "Date: "}</span>
            {formattedDate ? (
              <span className="font-semibold">{formattedDate}</span>
            ) : (
              <span className="inline-block w-36 border-b border-slate-700 align-baseline" />
            )}
          </div>
        </div>
      </div>

      {/* Recipient, Subject & Salutation omitted completely for Blank Letterhead */}
      {!isBlank && (
        <>
          {/* Recipient Section (Left-aligned) */}
          {(() => {
            const isAging = Boolean(letter.id?.startsWith("ltr_aging_"));
            const displayOrg = isAging ? undefined : letter.recipient_organization;
            const displayAddress = letter.recipient_address?.trim() || "Addis Ababa";
            return (
              <div className={`space-y-0.5 text-left ${bodyFontClass} text-slate-950`}>
                <p className="font-bold">{isAm ? "ለ፡" : "To:"}</p>
                {displayOrg && <p className="font-bold">{displayOrg}</p>}
                {letter.recipient_name && (
                  <p className="font-semibold">{letter.recipient_name}</p>
                )}
                {displayAddress && (
                  <p className="font-medium text-slate-900">{displayAddress}</p>
                )}
              </div>
            );
          })()}

          {/* Subject Line (Underlined) */}
          {letter.subject && (
            <div className={`${bodyFontClass} text-slate-950 pt-1`}>
              <span className="font-bold">{isAm ? "ጉዳዩ፡ " : "SUBJECT: "}</span>
              <span className="font-bold underline underline-offset-4">{letter.subject}</span>
            </div>
          )}

          {/* Salutation */}
          {letter.salutation && (
            <p className={`${bodyFontClass} font-semibold text-slate-950`}>
              {letter.salutation}
            </p>
          )}
        </>
      )}
    </div>
  );

  const renderContinuationTop = () => (
    <div className="mt-4 pb-3 border-b border-slate-300 flex items-center justify-end gap-6 text-xs text-slate-800">
      <div>
        <span className="font-bold">{isAm ? "መ.ቁ፡ " : "Ref No: "}</span>
        <span className="font-semibold">{letter.ref_no}</span>
      </div>
      <div>
        <span className="font-bold">{isAm ? "ቀን፡ " : "Date: "}</span>
        <span className="font-semibold">{formattedDate}</span>
      </div>
    </div>
  );

  const renderFooter = (pageIndex: number, pageCount: number) => (
    <div className="mt-auto pt-3 space-y-2">
      {pageCount > 1 && (
        <div className="text-right text-[11px] font-semibold text-slate-600">
          {isAm
            ? `ገጽ ${pageIndex + 1} / ${pageCount}`
            : `Page ${pageIndex + 1} of ${pageCount}`}
        </div>
      )}
      <footer className="pt-3 border-t-2 border-slate-900 text-xs text-slate-900">
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 font-semibold">
          {companyPhone && (
            <span className="inline-flex items-center gap-1.5">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-3.5 h-3.5 shrink-0 text-slate-950"
                aria-hidden="true"
              >
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              <span>{companyPhone}</span>
            </span>
          )}

          {companyEmail && (
            <span className="inline-flex items-center gap-1.5">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-3.5 h-3.5 shrink-0 text-slate-950"
                aria-hidden="true"
              >
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </svg>
              <span>{companyEmail}</span>
            </span>
          )}

          {companyAddress && (
            <span className="inline-flex items-center gap-1.5">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-3.5 h-3.5 shrink-0 text-slate-950"
                aria-hidden="true"
              >
                <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              <span>{companyAddress}</span>
            </span>
          )}
        </div>
      </footer>
    </div>
  );

  const modalContent = (
    <div className="print-modal-backdrop fixed inset-0 z-[9999] overflow-y-auto flex items-start sm:items-center justify-center p-2 sm:p-6 bg-slate-900/55 backdrop-blur-[2px] print:bg-white print:p-0">
      <div className="print-modal-content glass-popup w-full max-w-4xl my-auto max-h-[94dvh] flex flex-col bg-white text-slate-900 rounded-xl border border-slate-200 overflow-hidden print:max-h-none print:border-none print:shadow-none print:w-full print:max-w-full print:rounded-none">
        {/* Controls Bar (Hidden during print) */}
        <div className="flex flex-col gap-3 p-3.5 sm:p-4 border-b border-slate-200 bg-white shrink-0 print:hidden no-print">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                {isBlank ? "Blank Official Letterhead Preview" : "Official Letter Preview"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isBlank ? (
                  <>
                    Ref No &amp; Date only · Subject, Body &amp; To omitted ·{" "}
                    {isAm ? "አማርኛ (Amharic)" : "English"}
                  </>
                ) : (
                  <>
                    {letter.ref_no} · {isAm ? "አማርኛ (Amharic)" : "English"} ·{" "}
                    <span className="font-semibold text-slate-700">
                      {totalPages} {totalPages === 1 ? "Page" : "Pages"}
                    </span>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer min-h-[38px]">
                <input
                  type="checkbox"
                  checked={attachAgreement}
                  onChange={(e) => setAttachAgreement(e.target.checked)}
                  className="rounded border-slate-400 accent-slate-900"
                />
                <span>Attach Agreement (Page 2)</span>
              </label>
              {!isBlank && (
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <span>Font:</span>
                  <select
                    value={fontSize}
                    onChange={(e) =>
                      onUpdateFontSize(letter.id, normalizeFontSize(e.target.value))
                    }
                    aria-label="Font size"
                    className="app-input h-9 w-auto text-xs font-semibold bg-white"
                  >
                    {LETTER_FONT_SIZE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer min-h-[38px] transition-colors"
              >
                {isBlank ? "Print Blank Letterhead" : "Print Letter"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer min-h-[38px]"
              >
                Close
              </button>
            </div>
          </div>

          {attachAgreement && (
            <div className="space-y-2 pt-2 border-t border-slate-300 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="font-bold text-slate-700">Customer:</label>
                  <input
                    type="text"
                    value={agCustomerName}
                    onChange={(e) => setAgCustomerName(e.target.value)}
                    placeholder="ገዢ / Customer Name"
                    className="app-input h-7 w-40 text-xs bg-white"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-700">HCB Prices (0=hide):</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={agPrice10}
                    onChange={(e) => setAgPrice10(e.target.value)}
                    placeholder="10"
                    title="HCB 10 Price (0 to hide)"
                    className="app-input h-7 w-14 text-xs bg-white font-mono"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={agPrice15}
                    onChange={(e) => setAgPrice15(e.target.value)}
                    placeholder="15"
                    title="HCB 15 Price (0 to hide)"
                    className="app-input h-7 w-14 text-xs bg-white font-mono"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={agPrice20}
                    onChange={(e) => setAgPrice20(e.target.value)}
                    placeholder="20"
                    title="HCB 20 Price (0 to hide)"
                    className="app-input h-7 w-14 text-xs bg-white font-mono"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={agPrice24}
                    onChange={(e) => setAgPrice24(e.target.value)}
                    placeholder="24"
                    title="HCB 24 Price (0 to hide)"
                    className="app-input h-7 w-14 text-xs bg-white font-mono"
                  />
                </div>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agTransportIncluded}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAgTransportIncluded(checked);
                      if (checked) setAgTransportExcluded(false);
                    }}
                    className="rounded border-slate-400"
                  />
                  Transport Included
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agTransportExcluded}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAgTransportExcluded(checked);
                      if (checked) setAgTransportIncluded(false);
                    }}
                    className="rounded border-slate-400"
                  />
                  Transport Excluded
                </label>
                <div className="flex items-center gap-1.5">
                  <label className="font-bold text-slate-700">Block Qty (Sec 5):</label>
                  <input
                    type="text"
                    value={agPaymentBlockQty}
                    onChange={(e) => setAgPaymentBlockQty(e.target.value)}
                    placeholder="e.g. 5,000"
                    className="app-input h-7 w-24 text-xs font-mono bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded border border-slate-300">
                  <span className="font-bold text-[11px] text-slate-700">አቅራቢ:</span>
                  <input type="text" value={agSupplierAddress} onChange={(e) => setAgSupplierAddress(e.target.value)} placeholder="አድራሻ" className="app-input h-6 w-20 text-[11px] bg-white" />
                  <input type="text" value={agSupplierCity} onChange={(e) => setAgSupplierCity(e.target.value)} placeholder="ከተማ" className="app-input h-6 w-20 text-[11px] bg-white" />
                  <input type="text" value={agSupplierWoreda} onChange={(e) => setAgSupplierWoreda(e.target.value)} placeholder="ወረዳ" className="app-input h-6 w-14 text-[11px] bg-white" />
                  <input type="text" value={agSupplierHouseNo} onChange={(e) => setAgSupplierHouseNo(e.target.value)} placeholder="የቤ.ቁ" className="app-input h-6 w-14 text-[11px] bg-white" />
                  <input type="text" value={agSupplierTin} onChange={(e) => setAgSupplierTin(e.target.value)} placeholder="TIN" className="app-input h-6 w-24 text-[11px] bg-white font-mono" />
                  <input type="text" value={agSupplierPhone} onChange={(e) => setAgSupplierPhone(e.target.value)} placeholder="ስልክ" className="app-input h-6 w-24 text-[11px] bg-white font-mono" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded border border-slate-300">
                  <span className="font-bold text-[11px] text-slate-700">ገዢ:</span>
                  <input type="text" value={agCustomerAddress} onChange={(e) => setAgCustomerAddress(e.target.value)} placeholder="አድራሻ" className="app-input h-6 w-20 text-[11px] bg-white" />
                  <input type="text" value={agCustomerCity} onChange={(e) => setAgCustomerCity(e.target.value)} placeholder="ከተማ" className="app-input h-6 w-20 text-[11px] bg-white" />
                  <input type="text" value={agCustomerWoreda} onChange={(e) => setAgCustomerWoreda(e.target.value)} placeholder="ወረዳ" className="app-input h-6 w-14 text-[11px] bg-white" />
                  <input type="text" value={agCustomerHouseNo} onChange={(e) => setAgCustomerHouseNo(e.target.value)} placeholder="የቤ.ቁ" className="app-input h-6 w-14 text-[11px] bg-white" />
                  <input type="text" value={agCustomerTin} onChange={(e) => setAgCustomerTin(e.target.value)} placeholder="TIN" className="app-input h-6 w-24 text-[11px] bg-white font-mono" />
                  <input type="text" value={agCustomerPhone} onChange={(e) => setAgCustomerPhone(e.target.value)} placeholder="ስልክ" className="app-input h-6 w-24 text-[11px] bg-white font-mono" />
                </div>
              </div>
            </div>
          )}

          {isBlank && (
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-300 text-xs">
              <div className="inline-flex rounded border border-slate-300 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setBlankLang("am");
                    setBlankRefNo((prev) => switchRefNoLanguage(prev, "am"));
                  }}
                  className={`px-2 py-1 rounded text-xs font-bold cursor-pointer ${
                    blankLang === "am"
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  አማርኛ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBlankLang("en");
                    setBlankRefNo((prev) => switchRefNoLanguage(prev, "en"));
                  }}
                  className={`px-2 py-1 rounded text-xs font-bold cursor-pointer ${
                    blankLang === "en"
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  English
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="font-bold text-slate-700">Ref #:</label>
                <input
                  type="text"
                  disabled={leaveRefEmpty}
                  value={blankRefNo}
                  onChange={(e) => setBlankRefNo(e.target.value)}
                  className="app-input h-7 w-32 text-xs font-mono font-bold bg-white disabled:opacity-50"
                />
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={leaveRefEmpty}
                    onChange={(e) => setLeaveRefEmpty(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  Blank line
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="font-bold text-slate-700">Date:</label>
                <input
                  type="date"
                  disabled={leaveDateEmpty}
                  value={blankDateISO}
                  onChange={(e) => setBlankDateISO(e.target.value)}
                  className="app-input h-7 w-auto text-xs font-mono bg-white disabled:opacity-50"
                />
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={leaveDateEmpty}
                    onChange={(e) => setLeaveDateEmpty(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  Blank line
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Preview Area with Hidden Pagination Measurer */}
        <div className="relative p-4 sm:p-6 overflow-y-auto flex-1 print:p-0 print:overflow-visible bg-slate-200 print:bg-white">
          {/* Hidden Off-flow Measurement Nodes (matching exact sheet width and typography) */}
          <div
            aria-hidden="true"
            className="absolute inset-x-4 sm:inset-x-6 top-4 sm:top-6 pointer-events-none invisible print:hidden"
          >
            <div className="w-full max-w-[740px] mx-auto p-8 sm:p-10 h-[268mm]">
              <div ref={innerSheetMeasureRef} className="h-full w-full relative">
                <div ref={headerMeasureRef}>{renderCompanyHeader()}</div>
                <div ref={page1TopMeasureRef}>{renderPage1Top()}</div>
                <div ref={contTopMeasureRef}>{renderContinuationTop()}</div>
                <div ref={footerMeasureRef}>{renderFooter(0, 2)}</div>
                <div
                  ref={probeContainerRef}
                  className={`mt-4 ${bodyFontClass} text-slate-950`}
                />
              </div>
            </div>
          </div>

          {/* Visible & Printable A4 Pages */}
          <div className="space-y-6 print:space-y-0">
            {pages.map((page, pageIdx) => {
              const isFirst = pageIdx === 0;
              const isLast = !attachAgreement && pageIdx === totalLetterPages - 1;
              return (
                <div
                  key={pageIdx}
                  className={`printable-letter-page relative isolate overflow-hidden mx-auto w-full max-w-[740px] bg-white text-slate-950 border border-slate-300 p-8 sm:p-10 h-[268mm] print:p-6 flex flex-col justify-between shadow-none ${
                    !isLast ? "printable-copy-break" : ""
                  }`}
                >
                  <div className="relative z-10">
                    {renderCompanyHeader()}
                    {isFirst ? renderPage1Top() : renderContinuationTop()}

                    {/* Body Slice */}
                    <div className={`mt-4 ${bodyFontClass} text-slate-950 leading-relaxed`}>
                      {page.blocks.length > 0 && (
                        <div className="space-y-3.5 text-justify">
                          {page.blocks.map((blockText, bIdx) => (
                            <p key={bIdx} className="whitespace-pre-line">
                              {blockText}
                            </p>
                          ))}
                        </div>
                      )}

                      {page.showClosing && letter.closing && (
                        <p className="pt-4 font-semibold">{letter.closing}</p>
                      )}
                    </div>
                  </div>

                  <div className="relative z-10">{renderFooter(pageIdx, totalPages)}</div>
                </div>
              );
            })}

            {attachAgreement && (
              <SupplyAgreementSheet
                contractNo={autoContractNo}
                dateISO={effectiveDateISO || letter.date}
                supplierAddress={agSupplierAddress}
                supplierCity={agSupplierCity}
                supplierWoreda={agSupplierWoreda}
                supplierHouseNo={agSupplierHouseNo}
                supplierTin={agSupplierTin}
                supplierPhone={agSupplierPhone}
                customerName={agCustomerName}
                customerAddress={agCustomerAddress}
                customerCity={agCustomerCity}
                customerWoreda={agCustomerWoreda}
                customerHouseNo={agCustomerHouseNo}
                customerTin={agCustomerTin}
                customerPhone={agCustomerPhone}
                priceHcb10={agPrice10}
                priceHcb15={agPrice15}
                priceHcb20={agPrice20}
                priceHcb24={agPrice24}
                transportIncluded={agTransportIncluded}
                transportExcluded={agTransportExcluded}
                paymentBlockQty={agPaymentBlockQty}
                pageNumberLabel={`ገጽ ${totalPages} / ${totalPages}`}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}
