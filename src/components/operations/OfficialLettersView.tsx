import { useState, useMemo, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useData } from "../../context/DataContext";
import type { AgreementFontSize, LetterFontSize, LetterLanguage, OfficialLetter, SupplyAgreement } from "../../types";
import { PageHeader } from "../common/PageHeader";
import { Button } from "../common/Button";
import { EmptyState } from "../common/EmptyState";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { EthiopianDateInput } from "../common/EthiopianDateInput";
import { AutocompleteInput } from "../common/AutocompleteInput";
import {
  buildSavedCustomerSuggestions,
  type SavedCustomerSuggestion,
} from "../../lib/entitySuggestions";
import { getCompanyPrintDetails } from "../../lib/constants";
import { todayISO } from "../../lib/format";
import { notifyError, notifySuccess } from "../../lib/notify";
import { useShortcutNew } from "../../lib/shortcuts";
import {
  AGREEMENT_FONT_SIZE_OPTIONS,
  LETTER_CLOSINGS,
  LETTER_FONT_SIZE_CLASSES,
  LETTER_FONT_SIZE_OPTIONS,
  LETTER_SALUTATIONS,
  OFFICIAL_LETTER_TEMPLATES,
  formatLetterDate,
  getNextAgreementContractNo,
  getNextLetterRefNo,
  mapClosingForLanguage,
  mapSalutationForLanguage,
  normalizeAgreementFontSize,
  normalizeFontSize,
  switchRefNoLanguage,
  updateRefNoYearForDate,
} from "../../lib/letterUtils";
import { OfficialLetterModal } from "./OfficialLetterModal";
import { SupplyAgreementModal } from "./SupplyAgreementModal";
import { SupplyAgreementSheet } from "./SupplyAgreementSheet";
import {
  clearDraft,
  APP_DRAFTS_HYDRATED_EVENT,
  loadDraft,
  saveDraft,
} from "../../lib/draftStorage";
import { compareByDate, type DateSortOrder } from "../../lib/dateSort";

export function OfficialLettersView() {
  const location = useLocation();
  const {
    customers = [],
    sales = [],
    orders = [],
    company,
    hcbTypes = [],
    officialLetters: letters,
    setOfficialLetters: setLetters,
    supplyAgreements: agreements,
    setSupplyAgreements: setAgreements,
  } = useData();
  const initialDraft = useMemo(() => loadDraft<any>("official_letter"), []);

  const [activePage, setActivePage] = useState<"letters" | "agreement">(
    () => ((location.state as any)?.openTab === "agreement" ? "agreement" : "letters")
  );
  const [search, setSearch] = useState("");
  const [dateSortOrder, setDateSortOrder] = useState<DateSortOrder>("desc");
  const [modalOpen, setModalOpen] = useState<boolean>(() => Boolean(initialDraft?.isOpen));
  const [editingId, setEditingId] = useState<string | null>(() => initialDraft?.data?.editingId ?? null);
  const [printingLetter, setPrintingLetter] = useState<OfficialLetter | null>(null);
  const [printingAgreement, setPrintingAgreement] = useState<SupplyAgreement | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteAgreementId, setDeleteAgreementId] = useState<string | null>(null);
  const [draftRecovered, setDraftRecovered] = useState<boolean>(() => Boolean(initialDraft?.isOpen));

  useEffect(() => {
    const tab = (location.state as any)?.openTab;
    if (tab === "agreement" || tab === "letters") {
      setActivePage(tab);
    }
  }, [location.state]);

  const getDefaultHcbPrice = (sizeCode: string) => {
    const match = hcbTypes.find((h) => h.code.toUpperCase().includes(sizeCode));
    return match ? String(match.default_price ?? 0) : "";
  };

  const {
    name: companyName,
    nameAm: companyNameAm,
    phone: companyPhone,
    tin: companyTin,
    subcity: companySubcity,
    woreda: companyWoreda,
    houseNo: companyHouseNo,
  } = getCompanyPrintDetails(company);
  const supplierDisplayName = (companyNameAm || companyName || "Hollow Concrete Block Factory").trim();

  // Agreement Page (Page 2) state - Dates & Ref are auto, supplier from settings (editable)
  const [agDate, setAgDate] = useState<string>(() => todayISO());
  const [agContractNo, setAgContractNo] = useState<string>(() =>
    getNextAgreementContractNo(agreements, todayISO())
  );
  const [agFontSize, setAgFontSize] = useState<AgreementFontSize>(12);
  const [agEditingId, setAgEditingId] = useState<string | null>(null);
  const [agSupplierName, setAgSupplierName] = useState<string>(() => supplierDisplayName);
  const [agSupplierAddress, setAgSupplierAddress] = useState<string>(() => (company?.address || "").trim());
  const [agSupplierCity, setAgSupplierCity] = useState<string>(() => companySubcity);
  const [agSupplierWoreda, setAgSupplierWoreda] = useState<string>(() => companyWoreda);
  const [agSupplierHouseNo, setAgSupplierHouseNo] = useState<string>(() => companyHouseNo);
  const [agSupplierTin, setAgSupplierTin] = useState<string>(() => companyTin);
  const [agSupplierPhone, setAgSupplierPhone] = useState<string>(() => companyPhone);

  const [agCustomerName, setAgCustomerName] = useState<string>("");
  const [agCustomerAddress, setAgCustomerAddress] = useState<string>("");
  const [agCustomerCity, setAgCustomerCity] = useState<string>("");
  const [agCustomerWoreda, setAgCustomerWoreda] = useState<string>("");
  const [agCustomerHouseNo, setAgCustomerHouseNo] = useState<string>("");
  const [agCustomerTin, setAgCustomerTin] = useState<string>("");
  const [agCustomerPhone, setAgCustomerPhone] = useState<string>("");

  const [agPrice10, setAgPrice10] = useState<string>("");
  const [agPrice15, setAgPrice15] = useState<string>("");
  const [agPrice20, setAgPrice20] = useState<string>("");
  const [agPrice24, setAgPrice24] = useState<string>("");
  const [agTransportIncluded, setAgTransportIncluded] = useState<boolean>(false);
  const [agTransportExcluded, setAgTransportExcluded] = useState<boolean>(false);
  const [agPaymentBlockQty, setAgPaymentBlockQty] = useState<string>("");
  const [agPaymentTermOption, setAgPaymentTermOption] = useState<string>("1 month");
  const [agPaymentTermCustom, setAgPaymentTermCustom] = useState<string>("");
  const [agDeliveryLocation, setAgDeliveryLocation] = useState<string>("");
  const [agSection5CustomEnabled, setAgSection5CustomEnabled] = useState<boolean>(false);
  const [agSection5CustomText, setAgSection5CustomText] = useState<string>("");

  useEffect(() => {
    if (agEditingId) return;
    setAgSupplierName(supplierDisplayName);
    setAgSupplierAddress((company?.address || "").trim());
    setAgSupplierCity(companySubcity);
    setAgSupplierWoreda(companyWoreda);
    setAgSupplierHouseNo(companyHouseNo);
    setAgSupplierTin(companyTin);
    setAgSupplierPhone(companyPhone);
  }, [
    agEditingId,
    supplierDisplayName,
    company?.address,
    companySubcity,
    companyWoreda,
    companyHouseNo,
    companyTin,
    companyPhone,
  ]);

  // Editor form state
  const [language, setLanguage] = useState<LetterLanguage>(() => initialDraft?.data?.language || "am");
  const [refNo, setRefNo] = useState<string>(() => initialDraft?.data?.refNo || "");
  const [letterDate, setLetterDate] = useState<string>(() => initialDraft?.data?.letterDate || todayISO());
  const [fontSize, setFontSize] = useState<LetterFontSize>(() =>
    normalizeFontSize(initialDraft?.data?.fontSize ?? 14)
  );
  const [recipientName, setRecipientName] = useState<string>(
    () => initialDraft?.data?.recipientName || ""
  );
  const [recipientOrganization, setRecipientOrganization] = useState<string>(
    () => initialDraft?.data?.recipientOrganization || ""
  );
  const [recipientAddress, setRecipientAddress] = useState<string>(
    () => initialDraft?.data?.recipientAddress || "Addis Ababa"
  );
  const [subject, setSubject] = useState<string>(() => initialDraft?.data?.subject || "");
  const [salutation, setSalutation] = useState<string>(
    () => initialDraft?.data?.salutation || LETTER_SALUTATIONS[0].am
  );
  const [body, setBody] = useState<string>(() => initialDraft?.data?.body || "");
  const [closing, setClosing] = useState<string>(
    () => initialDraft?.data?.closing || LETTER_CLOSINGS[0].am
  );
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);

  useEffect(() => {
    const handleHydrated = () => {
      if (!modalOpen) {
        const d = loadDraft<any>("official_letter");
        if (d?.isOpen && d.data) {
          setEditingId(d.data.editingId ?? null);
          setLanguage(d.data.language || "am");
          setRefNo(d.data.refNo || "");
          setLetterDate(d.data.letterDate || todayISO());
          setFontSize(normalizeFontSize(d.data.fontSize ?? 14));
          setRecipientName(d.data.recipientName || "");
          setRecipientOrganization(d.data.recipientOrganization || "");
          setRecipientAddress(d.data.recipientAddress || "Addis Ababa");
          setSubject(d.data.subject || "");
          setSalutation(d.data.salutation || LETTER_SALUTATIONS[0].am);
          setBody(d.data.body || "");
          setClosing(d.data.closing || LETTER_CLOSINGS[0].am);
          setDraftRecovered(true);
          setModalOpen(true);
        }
      }
    };
    window.addEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    return () => {
      window.removeEventListener(APP_DRAFTS_HYDRATED_EVENT, handleHydrated);
    };
  }, [modalOpen]);

  const handleResetAgreementForm = (currentAgreements = agreements) => {
    const today = todayISO();
    setAgEditingId(null);
    setAgDate(today);
    setAgContractNo(getNextAgreementContractNo(currentAgreements, today));
    setAgFontSize(12);
    setAgSupplierName(supplierDisplayName);
    setAgSupplierAddress((company?.address || "").trim());
    setAgSupplierCity(companySubcity);
    setAgSupplierWoreda(companyWoreda);
    setAgSupplierHouseNo(companyHouseNo);
    setAgSupplierTin(companyTin);
    setAgSupplierPhone(companyPhone);
    setAgCustomerName("");
    setAgCustomerAddress("");
    setAgCustomerCity("");
    setAgCustomerWoreda("");
    setAgCustomerHouseNo("");
    setAgCustomerTin("");
    setAgCustomerPhone("");
    setAgPrice10("");
    setAgPrice15("");
    setAgPrice20("");
    setAgPrice24("");
    setAgTransportIncluded(false);
    setAgTransportExcluded(false);
    setAgPaymentBlockQty("");
    setAgPaymentTermOption("1 month");
    setAgPaymentTermCustom("");
    setAgDeliveryLocation("");
    setAgSection5CustomEnabled(false);
    setAgSection5CustomText("");
  };

  const buildCurrentAgreementRecord = (): SupplyAgreement => {
    const nowISO = new Date().toISOString();
    const existing = agEditingId ? agreements.find((a) => a.id === agEditingId) : undefined;
    return {
      id: agEditingId || "agr-" + Math.random().toString(36).substring(2, 9),
      contract_no: agContractNo.trim() || getNextAgreementContractNo(agreements, agDate),
      date: agDate || todayISO(),
      font_size: normalizeAgreementFontSize(agFontSize),
      supplier_name: agSupplierName.trim() || supplierDisplayName,
      supplier_address: agSupplierAddress.trim(),
      supplier_city: agSupplierCity.trim(),
      supplier_woreda: agSupplierWoreda.trim(),
      supplier_house_no: agSupplierHouseNo.trim(),
      supplier_tin: agSupplierTin.trim(),
      supplier_phone: agSupplierPhone.trim(),
      customer_name: agCustomerName.trim(),
      customer_address: agCustomerAddress.trim(),
      customer_city: agCustomerCity.trim(),
      customer_woreda: agCustomerWoreda.trim(),
      customer_house_no: agCustomerHouseNo.trim(),
      customer_tin: agCustomerTin.trim(),
      customer_phone: agCustomerPhone.trim(),
      price_hcb_10: agPrice10.trim(),
      price_hcb_15: agPrice15.trim(),
      price_hcb_20: agPrice20.trim(),
      price_hcb_24: agPrice24.trim(),
      transport_included: agTransportIncluded,
      transport_excluded: agTransportExcluded,
      payment_block_qty: agPaymentBlockQty.trim(),
      payment_term_option: agPaymentTermOption,
      payment_term_custom: agPaymentTermCustom.trim(),
      delivery_location: agDeliveryLocation.trim(),
      section_5_custom_enabled: agSection5CustomEnabled,
      section_5_custom_text: agSection5CustomText.trim(),
      created_at: existing?.created_at || nowISO,
      updated_at: nowISO,
    };
  };

  const handleSaveAgreement = (andPrint: boolean) => {
    const record = buildCurrentAgreementRecord();
    if (agEditingId) {
      setAgreements((prev) => prev.map((a) => (a.id === agEditingId ? record : a)));
      notifySuccess(`Supply agreement ${record.contract_no} updated.`);
    } else {
      const nextList = [record, ...agreements];
      setAgreements(nextList);
      notifySuccess(`Supply agreement ${record.contract_no} saved.`);
      handleResetAgreementForm(nextList);
    }
    if (andPrint) {
      setPrintingAgreement(record);
    }
  };

  const handleLoadAgreement = (ag: SupplyAgreement) => {
    setAgEditingId(ag.id);
    setAgContractNo(ag.contract_no);
    setAgDate(ag.date);
    setAgFontSize(normalizeAgreementFontSize(ag.font_size));
    setAgSupplierName(ag.supplier_name ?? supplierDisplayName);
    setAgSupplierAddress(ag.supplier_address ?? (company?.address || "").trim());
    setAgSupplierCity(ag.supplier_city ?? companySubcity);
    setAgSupplierWoreda(ag.supplier_woreda ?? companyWoreda);
    setAgSupplierHouseNo(ag.supplier_house_no ?? companyHouseNo);
    setAgSupplierTin(ag.supplier_tin ?? companyTin);
    setAgSupplierPhone(ag.supplier_phone ?? companyPhone);
    setAgCustomerName(ag.customer_name);
    setAgCustomerAddress(ag.customer_address ?? "");
    setAgCustomerCity(ag.customer_city ?? "");
    setAgCustomerWoreda(ag.customer_woreda ?? "");
    setAgCustomerHouseNo(ag.customer_house_no ?? "");
    setAgCustomerTin(ag.customer_tin ?? "");
    setAgCustomerPhone(ag.customer_phone ?? "");
    setAgPrice10(ag.price_hcb_10);
    setAgPrice15(ag.price_hcb_15);
    setAgPrice20(ag.price_hcb_20);
    setAgPrice24(ag.price_hcb_24);
    setAgTransportIncluded(ag.transport_included);
    setAgTransportExcluded(ag.transport_excluded);
    setAgPaymentBlockQty(ag.payment_block_qty ?? "");
    setAgPaymentTermOption(ag.payment_term_option ?? "1 month");
    setAgPaymentTermCustom(ag.payment_term_custom ?? "");
    setAgDeliveryLocation(ag.delivery_location ?? "");
    setAgSection5CustomEnabled(ag.section_5_custom_enabled ?? false);
    setAgSection5CustomText(ag.section_5_custom_text ?? "");
  };

  useEffect(() => {
    if (!modalOpen) return;
    saveDraft(
      "official_letter",
      {
        editingId,
        language,
        refNo,
        letterDate,
        fontSize,
        recipientName,
        recipientOrganization,
        recipientAddress,
        subject,
        salutation,
        body,
        closing,
      },
      {
        isOpen: true,
        summary: subject.trim() || refNo.trim() || "Draft",
      }
    );
  }, [
    modalOpen,
    editingId,
    language,
    refNo,
    letterDate,
    fontSize,
    recipientName,
    recipientOrganization,
    recipientAddress,
    subject,
    salutation,
    body,
    closing,
  ]);

  const closeLetterModal = () => {
    setModalOpen(false);
    setDraftRecovered(false);
    clearDraft("official_letter");
  };

  const savedCustomerSuggestions = useMemo(
    () => buildSavedCustomerSuggestions({ customers, sales, orders }),
    [customers, sales, orders]
  );

  const handleOpenNew = () => {
    const today = todayISO();
    const defaultLang: LetterLanguage = "am";
    setEditingId(null);
    setLanguage(defaultLang);
    setLetterDate(today);
    setRefNo(getNextLetterRefNo(letters, defaultLang, today));
    setFontSize(14);
    setRecipientName("");
    setRecipientOrganization("");
    setRecipientAddress("Addis Ababa");
    setSubject("");
    setSalutation(LETTER_SALUTATIONS[0][defaultLang]);
    setBody("");
    setClosing(LETTER_CLOSINGS[0][defaultLang]);
    setActiveTemplateId(null);
    setDraftRecovered(false);
    setModalOpen(true);
  };

  const handleOpenBlankLetterhead = (overrideLang?: LetterLanguage, overrideRef?: string, overrideDate?: string) => {
    const lang: LetterLanguage = overrideLang || "am";
    const dateVal = overrideDate || todayISO();
    const nextRef = overrideRef?.trim() || getNextLetterRefNo(letters, lang, dateVal);
    setPrintingLetter({
      id: "blank-letterhead",
      ref_no: nextRef,
      date: dateVal,
      language: lang,
      font_size: 14,
      is_blank: true,
      subject: "",
      salutation: "",
      body: "",
      closing: "",
      created_at: new Date().toISOString(),
    });
  };

  useShortcutNew(handleOpenNew);

  const handleOpenEdit = (letter: OfficialLetter) => {
    const lang: LetterLanguage = letter.language === "en" ? "en" : "am";
    setEditingId(letter.id);
    setLanguage(lang);
    setRefNo(letter.ref_no);
    setLetterDate(letter.date || todayISO());
    setFontSize(normalizeFontSize(letter.font_size));
    setRecipientName(letter.recipient_name || "");
    setRecipientOrganization(letter.recipient_organization || "");
    setRecipientAddress(letter.recipient_address || "Addis Ababa");
    setSubject(letter.subject || "");
    setSalutation(letter.salutation || LETTER_SALUTATIONS[0][lang]);
    setBody(letter.body || "");
    setClosing(letter.closing || LETTER_CLOSINGS[0][lang]);
    setActiveTemplateId(null);
    setDraftRecovered(false);
    setModalOpen(true);
  };

  const handleApplyTemplate = (templateId: string) => {
    const tpl = OFFICIAL_LETTER_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const content = tpl[language];
    setSubject(content.subject);
    setSalutation(content.salutation);
    setBody(content.body);
    setClosing(content.closing);
    setActiveTemplateId(templateId);
  };

  const handleLanguageSwitch = (nextLang: LetterLanguage) => {
    if (nextLang === language) return;
    const prevLang = language;
    setLanguage(nextLang);
    setRefNo((prev) => switchRefNoLanguage(prev, nextLang));

    if (activeTemplateId) {
      const tpl = OFFICIAL_LETTER_TEMPLATES.find((t) => t.id === activeTemplateId);
      if (tpl) {
        const prevContent = tpl[prevLang];
        const nextContent = tpl[nextLang];
        if (subject.trim() === prevContent.subject.trim()) {
          setSubject(nextContent.subject);
        }
        if (body.trim() === prevContent.body.trim()) {
          setBody(nextContent.body);
        }
        setSalutation(nextContent.salutation);
        setClosing(nextContent.closing);
        return;
      }
    }

    setSalutation((prev) => mapSalutationForLanguage(prev, nextLang));
    setClosing((prev) => mapClosingForLanguage(prev, nextLang));
  };

  const handleDateChange = (newIsoDate: string) => {
    setLetterDate(newIsoDate);
    if (!editingId) {
      setRefNo((prev) => updateRefNoYearForDate(prev, newIsoDate));
    }
  };

  const applyCustomerSuggestion = (item: SavedCustomerSuggestion) => {
    setRecipientName(item.name);
    setRecipientAddress(item.address?.trim() || "Addis Ababa");
  };

  const saveLetter = (andPrint: boolean) => {
    if (!refNo.trim()) {
      notifyError("Reference Number is required.");
      return;
    }
    if (!letterDate.trim()) {
      notifyError("Letter Date is required.");
      return;
    }
    if (!subject.trim()) {
      notifyError("Subject Line is required.");
      return;
    }
    if (!body.trim()) {
      notifyError("Letter Body Paragraphs are required.");
      return;
    }

    const nowISO = new Date().toISOString();
    const existing = editingId ? letters.find((l) => l.id === editingId) : undefined;

    const record: OfficialLetter = {
      id: editingId || "ltr-" + Math.random().toString(36).substring(2, 9),
      ref_no: refNo.trim(),
      date: letterDate,
      language,
      font_size: normalizeFontSize(fontSize),
      recipient_name: recipientName.trim() || undefined,
      recipient_organization: recipientOrganization.trim() || undefined,
      recipient_address: recipientAddress.trim() || "Addis Ababa",
      subject: subject.trim(),
      salutation: salutation.trim() || LETTER_SALUTATIONS[0][language],
      body: body.trim(),
      closing: closing.trim() || LETTER_CLOSINGS[0][language],
      created_at: existing?.created_at || nowISO,
      updated_at: nowISO,
    };

    if (editingId) {
      setLetters((prev) => prev.map((l) => (l.id === editingId ? record : l)));
      notifySuccess(`Official letter ${record.ref_no} updated.`);
    } else {
      setLetters((prev) => [record, ...prev]);
      notifySuccess(`Official letter ${record.ref_no} saved.`);
    }

    clearDraft("official_letter");
    setDraftRecovered(false);
    setModalOpen(false);
    if (andPrint) {
      setPrintingLetter(record);
    }
  };

  const handleUpdatePreviewFontSize = (letterId: string, nextSize: LetterFontSize) => {
    setLetters((prev) =>
      prev.map((l) =>
        l.id === letterId
          ? { ...l, font_size: nextSize, updated_at: new Date().toISOString() }
          : l
      )
    );
    setPrintingLetter((prev) =>
      prev && prev.id === letterId ? { ...prev, font_size: nextSize } : prev
    );
  };

  const handleUpdateAgreementPreviewFontSize = (
    agreementId: string,
    nextSize: AgreementFontSize
  ) => {
    setAgreements((prev) =>
      prev.map((a) =>
        a.id === agreementId
          ? { ...a, font_size: nextSize, updated_at: new Date().toISOString() }
          : a
      )
    );
    setPrintingAgreement((prev) =>
      prev && prev.id === agreementId ? { ...prev, font_size: nextSize } : prev
    );
    if (agEditingId === agreementId) {
      setAgFontSize(nextSize);
    }
  };

  const filtered = useMemo(() => {
    const sorted = [...letters].sort((a, b) =>
      compareByDate(a.date, b.date, dateSortOrder, a.created_at, b.created_at)
    );
    if (!search.trim()) return sorted;
    const q = search.toLowerCase();
    return sorted.filter(
      (l) =>
        l.ref_no.toLowerCase().includes(q) ||
        l.subject.toLowerCase().includes(q) ||
        (l.recipient_name || "").toLowerCase().includes(q) ||
        (l.recipient_organization || "").toLowerCase().includes(q) ||
        (l.recipient_address || "").toLowerCase().includes(q) ||
        l.body.toLowerCase().includes(q) ||
        l.date.includes(q)
    );
  }, [letters, search, dateSortOrder]);

  const metrics = useMemo(() => {
    const amCount = letters.filter((l) => l.language === "am").length;
    const enCount = letters.filter((l) => l.language === "en").length;
    return { total: letters.length, amCount, enCount };
  }, [letters]);

  const isAm = language === "am";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Official Letters & Supply Agreement"
        subtitle="Draft, save, and print formal official letters (Page 1) and Amharic HCB Supply Agreements (Page 2)"
        actions={
          activePage === "letters" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenBlankLetterhead()}
                className="font-bold whitespace-nowrap"
              >
                Blank Letterhead (Ref &amp; Date)
              </Button>
              <Button
                onClick={handleOpenNew}
                className="bg-slate-900 hover:bg-black text-white font-bold whitespace-nowrap"
              >
                + New Official Letter
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleResetAgreementForm()}
                className="font-bold whitespace-nowrap"
              >
                + New Agreement
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSaveAgreement(false)}
                className="font-bold whitespace-nowrap"
              >
                Save Agreement
              </Button>
              <Button
                type="button"
                onClick={() => setPrintingAgreement(buildCurrentAgreementRecord())}
                className="bg-slate-900 hover:bg-black text-white font-bold whitespace-nowrap"
              >
                Print Agreement
              </Button>
            </div>
          )
        }
      />

      {/* Page Switcher Tabs: Letter | Agreement */}
      <div className="app-card p-1.5 inline-flex flex-wrap items-center gap-1 bg-white">
        <button
          type="button"
          onClick={() => setActivePage("letters")}
          className={`px-3.5 py-2 rounded text-xs font-bold transition cursor-pointer ${
            activePage === "letters"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          Letter ({letters.length})
        </button>
        <button
          type="button"
          onClick={() => setActivePage("agreement")}
          className={`px-3.5 py-2 rounded text-xs font-bold transition cursor-pointer ${
            activePage === "agreement"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          Agreement ({agreements.length})
        </button>
      </div>

      {activePage === "letters" ? (
        <>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Total Official Letters
          </span>
          <p className="text-xl font-black text-foreground tabular-nums">
            {metrics.total}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Saved locally on this device
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            Amharic Letters (አማርኛ)
          </span>
          <p className="text-xl font-black text-foreground tabular-nums">
            {metrics.amCount}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Ref prefix: ፍብ
          </span>
        </div>

        <div className="app-card p-4 space-y-1">
          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
            English Letters
          </span>
          <p className="text-xl font-black text-foreground tabular-nums">
            {metrics.enCount}
          </p>
          <span className="text-[10px] text-muted-foreground font-semibold">
            Ref prefix: FIB
          </span>
        </div>
      </div>

      {/* Search & Date Order */}
      <div className="app-card p-3.5 flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:flex-1 min-w-0">
          <input
            type="text"
            placeholder="Search ref no (ፍብ / FIB), recipient, organization, subject, date..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="app-input h-9 text-xs w-full"
          />
        </div>
        <div className="w-full sm:w-auto shrink-0">
          <select
            value={dateSortOrder}
            onChange={(e) => setDateSortOrder(e.target.value as DateSortOrder)}
            className="app-input h-9 text-xs w-full sm:w-40"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
        </div>
      </div>

      {/* Letters List */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No Official Letters Yet"
          description="Create formal Amharic or English official letters with automatic reference numbers, Ethiopian date formatting, and clean A4 letterhead printing."
          action={<Button onClick={handleOpenNew}>Create Official Letter</Button>}
        />
      ) : (
        <div className="app-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-slate-50/70 text-[11px] uppercase text-muted-foreground font-semibold">
                  <th className="px-3 py-2.5 text-left">Ref No</th>
                  <th className="px-3 py-2.5 text-left">Date</th>
                  <th className="px-3 py-2.5 text-left">Language</th>
                  <th className="px-3 py-2.5 text-left">Recipient</th>
                  <th className="px-3 py-2.5 text-left">Subject</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filtered.map((letter) => {
                  const recipientPrimary =
                    letter.recipient_organization ||
                    letter.recipient_name ||
                    "—";
                  const recipientSecondary =
                    letter.recipient_organization && letter.recipient_name
                      ? letter.recipient_name
                      : letter.recipient_address;

                  return (
                    <tr key={letter.id} className="hover:bg-slate-50/70 transition">
                      <td className="px-3 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {letter.ref_no}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap font-semibold text-foreground">
                        {formatLetterDate(letter.date, letter.language)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded border border-slate-300 bg-slate-100 text-[10px] font-bold text-slate-800">
                          {letter.language === "am" ? "አማርኛ" : "English"}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-bold text-foreground">{recipientPrimary}</div>
                        {recipientSecondary && (
                          <span className="block text-[10px] text-muted-foreground">
                            {recipientSecondary}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 max-w-xs">
                        <div className="font-bold text-foreground truncate" title={letter.subject}>
                          {letter.subject}
                        </div>
                        <span className="block text-[10px] text-muted-foreground">
                          Font: {normalizeFontSize(letter.font_size)}px
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPrintingLetter(letter)}
                            className="px-2 py-1 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold cursor-pointer"
                          >
                            Print
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(letter)}
                            className="px-2 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(letter.id)}
                            className="px-2 py-1 rounded border border-border text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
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
      )}
        </>
      ) : (
        <div className="space-y-5">
          {/* Page 2 Controls: Editable Ref & Date, Both Parties Details, HCB Prices, Transport, Payment Terms, Delivery Location */}
          <div className="app-card p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
              <div>
                <h2 className="text-sm font-black uppercase tracking-tight text-foreground">
                  የብሎኬት (HCB) አቅርቦት ውል — Agreement Controls
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Edit Contract No &amp; Date below · Enter 0 on an HCB price to hide that row
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <div className="flex items-center gap-1.5">
                  <label className="font-bold text-slate-700">የውል ቁጥር:</label>
                  <input
                    type="text"
                    value={agContractNo}
                    onChange={(e) => setAgContractNo(e.target.value)}
                    className="app-input h-7 w-28 text-xs font-mono font-bold bg-white"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="font-bold text-slate-700">የውል ቀን:</label>
                  <input
                    type="date"
                    value={agDate}
                    onChange={(e) => {
                      const d = e.target.value;
                      setAgDate(d);
                      if (!agEditingId && d) {
                        setAgContractNo(getNextAgreementContractNo(agreements, d));
                      }
                    }}
                    className="app-input h-7 w-auto text-xs font-mono bg-white"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="font-bold text-slate-700">Font Size:</label>
                  <select
                    value={agFontSize}
                    onChange={(e) => setAgFontSize(normalizeAgreementFontSize(e.target.value))}
                    className="app-input h-7 w-28 text-xs font-bold bg-white"
                  >
                    {AGREEMENT_FONT_SIZE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Both Parties Structured Inputs */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Supplier Inputs */}
              <div className="p-3 rounded border border-border bg-slate-50/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                    አቅራቢ (Supplier Details)
                  </span>
                  <span className="text-[10px] font-semibold text-muted-foreground">
                    Default from Settings
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-3">
                    <label className="app-label">አቅራቢ (Supplier Name)</label>
                    <input
                      type="text"
                      value={agSupplierName}
                      onChange={(e) => setAgSupplierName(e.target.value)}
                      placeholder={supplierDisplayName}
                      className="app-input h-8 text-xs font-semibold bg-white"
                    />
                  </div>
                  <div>
                    <label className="app-label">አድራሻ</label>
                    <input
                      type="text"
                      value={agSupplierAddress}
                      onChange={(e) => setAgSupplierAddress(e.target.value)}
                      placeholder="አድራሻ..."
                      className="app-input h-8 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="app-label">ክ/ከተማ (Subcity)</label>
                    <input
                      type="text"
                      value={agSupplierCity}
                      onChange={(e) => setAgSupplierCity(e.target.value)}
                      placeholder="ክ/ከተማ..."
                      className="app-input h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="app-label">ወረዳ</label>
                      <input
                        type="text"
                        value={agSupplierWoreda}
                        onChange={(e) => setAgSupplierWoreda(e.target.value)}
                        placeholder="ወረዳ"
                        className="app-input h-8 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="app-label">የቤ.ቁ</label>
                      <input
                        type="text"
                        value={agSupplierHouseNo}
                        onChange={(e) => setAgSupplierHouseNo(e.target.value)}
                        placeholder="የቤ.ቁ"
                        className="app-input h-8 text-xs bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="app-label">TIN</label>
                    <input
                      type="text"
                      value={agSupplierTin}
                      onChange={(e) => setAgSupplierTin(e.target.value)}
                      placeholder="TIN..."
                      className="app-input h-8 text-xs font-mono bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="app-label">ስልክ ቁጥር (Phone)</label>
                    <input
                      type="text"
                      value={agSupplierPhone}
                      onChange={(e) => setAgSupplierPhone(e.target.value)}
                      placeholder="ስልክ ቁጥር..."
                      className="app-input h-8 text-xs font-mono bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Buyer / Customer Inputs */}
              <div className="p-3 rounded border border-border bg-slate-50/70 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                    ገዢ (Buyer / Customer Details)
                  </span>
                  <span className="text-[10px] font-semibold text-muted-foreground">
                    Saved customer autocomplete
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-3">
                    <label className="app-label">ገዢ / Customer Name</label>
                    <AutocompleteInput<SavedCustomerSuggestion>
                      placeholder="Type or select customer name..."
                      value={agCustomerName}
                      onChange={setAgCustomerName}
                      items={savedCustomerSuggestions}
                      getPrimaryLabel={(c) => c.name}
                      getSearchText={(c) => `${c.name} ${c.phone} ${c.tin} ${c.address}`}
                      getMetaChips={(c) => [
                        { label: "Phone", value: c.phone },
                        { label: "TIN", value: c.tin },
                        { label: "Address", value: c.address },
                      ]}
                      onSelect={(item) => {
                        setAgCustomerName(item.name);
                        if (item.phone) setAgCustomerPhone(item.phone);
                        if (item.tin) setAgCustomerTin(item.tin);
                        if (item.address) setAgCustomerAddress(item.address);
                      }}
                      className="app-input h-8 text-xs font-semibold bg-white"
                    />
                  </div>
                  <div>
                    <label className="app-label">አድራሻ</label>
                    <input
                      type="text"
                      value={agCustomerAddress}
                      onChange={(e) => setAgCustomerAddress(e.target.value)}
                      placeholder="አድራሻ..."
                      className="app-input h-8 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="app-label">ከተማ</label>
                    <input
                      type="text"
                      value={agCustomerCity}
                      onChange={(e) => setAgCustomerCity(e.target.value)}
                      placeholder="ከተማ..."
                      className="app-input h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="app-label">ወረዳ</label>
                      <input
                        type="text"
                        value={agCustomerWoreda}
                        onChange={(e) => setAgCustomerWoreda(e.target.value)}
                        placeholder="ወረዳ"
                        className="app-input h-8 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="app-label">የቤ.ቁ</label>
                      <input
                        type="text"
                        value={agCustomerHouseNo}
                        onChange={(e) => setAgCustomerHouseNo(e.target.value)}
                        placeholder="የቤ.ቁ"
                        className="app-input h-8 text-xs bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="app-label">TIN</label>
                    <input
                      type="text"
                      value={agCustomerTin}
                      onChange={(e) => setAgCustomerTin(e.target.value)}
                      placeholder="TIN..."
                      className="app-input h-8 text-xs font-mono bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="app-label">ስልክ ቁጥር (Phone)</label>
                    <input
                      type="text"
                      value={agCustomerPhone}
                      onChange={(e) => setAgCustomerPhone(e.target.value)}
                      placeholder="ስልክ ቁጥር..."
                      className="app-input h-8 text-xs font-mono bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* HCB Prices (0 = hide), Transport, Delivery Location & Section 5 Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className={`${agSection5CustomEnabled ? "lg:col-span-7" : "lg:col-span-12"} space-y-3`}>
                {/* Row 1: HCB Prices */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="app-label">HCB 10 Price (0=hide)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0 = hide"
                      value={agPrice10}
                      onChange={(e) => setAgPrice10(e.target.value)}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="app-label">HCB 15 Price (0=hide)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0 = hide"
                      value={agPrice15}
                      onChange={(e) => setAgPrice15(e.target.value)}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="app-label">HCB 20 Price (0=hide)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0 = hide"
                      value={agPrice20}
                      onChange={(e) => setAgPrice20(e.target.value)}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="app-label">HCB 24 Price (0=hide)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0 = hide"
                      value={agPrice24}
                      onChange={(e) => setAgPrice24(e.target.value)}
                      className="app-input font-mono font-bold"
                    />
                  </div>
                </div>

                {/* Row 2: Transport, Delivery Location, Block Qty, Payment Term Dropdown & Section 5 Checkbox */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4 space-y-1.5">
                    <span className="app-label m-0">የማጓጓዣ ሁኔታ (Transport)</span>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground cursor-pointer">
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
                        <span>ማጓጓዣ ተካትቷል።</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground cursor-pointer">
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
                        <span>ማጓጓዣ አልተካተተም።</span>
                      </label>
                    </div>
                  </div>

                  <div className="sm:col-span-3 space-y-1.5">
                    <label className="app-label">የመረከቢያ ቦታ (Delivery Location)</label>
                    <input
                      type="text"
                      placeholder="ቦታ..."
                      value={agDeliveryLocation}
                      onChange={(e) => setAgDeliveryLocation(e.target.value)}
                      className="app-input text-xs bg-white"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="app-label">ብዛት (Sec 5)</label>
                    <input
                      type="text"
                      placeholder="____"
                      value={agPaymentBlockQty}
                      onChange={(e) => setAgPaymentBlockQty(e.target.value)}
                      disabled={agSection5CustomEnabled || agPaymentTermOption === "before_delivery"}
                      className="app-input font-mono font-bold text-xs disabled:opacity-50"
                    />
                  </div>

                  <div className="sm:col-span-3 space-y-1.5">
                    <label className="app-label">የክፍያ ሁኔታ (Sec 5)</label>
                    <div className="flex gap-1">
                      <select
                        value={agPaymentTermOption}
                        onChange={(e) => setAgPaymentTermOption(e.target.value)}
                        disabled={agSection5CustomEnabled}
                        className="app-input text-xs font-semibold flex-1 bg-white disabled:opacity-50"
                      >
                        <option value="1 month">1 ወር ባልበለጠ</option>
                        <option value="1 week">1 ሳምንት</option>
                        <option value="15 days">15 ቀናት</option>
                        <option value="20 days">20 ቀናት</option>
                        <option value="before_delivery">ቅድመ ክፍያ (Before Delivery)</option>
                        <option value="custom">ሌላ (ጻፍ)</option>
                      </select>
                      {agPaymentTermOption === "custom" && !agSection5CustomEnabled && (
                        <input
                          type="text"
                          value={agPaymentTermCustom}
                          onChange={(e) => setAgPaymentTermCustom(e.target.value)}
                          placeholder="ጻፍ..."
                          className="app-input text-xs flex-1 bg-white font-semibold"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 5 Custom Full Paragraph Toggle */}
                <div className="pt-1">
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agSection5CustomEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAgSection5CustomEnabled(checked);
                        if (checked && !agSection5CustomText.trim()) {
                          if (agPaymentTermOption === "before_delivery") {
                            setAgSection5CustomText(
                              `ገዢው ለተጠየቀው የብሎኬት ምርት በሙሉ ክፍያውን ከመረከቡ በፊት (በቅድሚያ) ይፈጽማል። አቅራቢውም ክፍያው እንደተፈጸመ የተጠየቀውን ምርት ያቀርባል።\n\nተፈጻሚ ሆኑ ታክሶችና ተቀናሽ ግብሮች በኢትዮጵያ የግብር ሕግ መሠረት ይፈጸማሉ።`
                            );
                          } else {
                            const qty = agPaymentBlockQty.trim() || "________";
                            const termText =
                              agPaymentTermOption === "1 week"
                                ? "በ1 ሳምንት ጊዜ ውስጥ"
                                : agPaymentTermOption === "15 days"
                                ? "በ15 ቀናት ጊዜ ውስጥ"
                                : agPaymentTermOption === "20 days"
                                ? "በ20 ቀናት ጊዜ ውስጥ"
                                : agPaymentTermOption === "custom"
                                ? agPaymentTermCustom.trim() || "____________________ ጊዜ ውስጥ"
                                : "ከ1 ወር ባልበለጠ ጊዜ ውስጥ";
                            setAgSection5CustomText(
                              `አቅራቢው ${qty} ብዛት ያለው ብሎኬት አቅርቦ ህጋዊ ደረሰኝ ካቀረበ በኋላ ገዢው ክፍያውን ${termText} ይፈጽማል።\n\nተፈጻሚ ሆኑ ታክሶችና ተቀናሽ ግብሮች በኢትዮጵያ የግብር ሕግ መሠረት ይፈጸማሉ።`
                            );
                          }
                        }
                      }}
                      className="rounded border-slate-400"
                    />
                    <span>ክፍል 5 ሙሉ አንቀጽ በራሴ ጻፍ (Custom Section 5 Paragraph)</span>
                  </label>
                </div>
              </div>

              {/* Right Column: Large Editable Textarea for Section 5 (placed right of HCB prices & delivery location when checked) */}
              {agSection5CustomEnabled && (
                <div className="lg:col-span-5 flex flex-col space-y-1.5">
                  <label className="app-label">
                    የክፍል 5 ሙሉ አንቀጽ (Section 5 Full Paragraph)
                  </label>
                  <textarea
                    rows={6}
                    value={agSection5CustomText}
                    onChange={(e) => setAgSection5CustomText(e.target.value)}
                    placeholder="የክፍል 5 ሙሉ አንቀጽ እዚህ ይጻፉ..."
                    className="app-input text-xs bg-white font-semibold w-full flex-1 min-h-[135px] leading-relaxed p-2.5 resize-y"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Live A4 Agreement Sheet Preview */}
          <div className="rounded border border-slate-300 bg-slate-200 p-4 sm:p-6 overflow-x-auto">
            <SupplyAgreementSheet
              contractNo={agContractNo}
              dateISO={agDate}
              fontSize={agFontSize}
              supplierName={agSupplierName}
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
              paymentTermOption={agPaymentTermOption}
              paymentTermCustom={agPaymentTermCustom}
              deliveryLocation={agDeliveryLocation}
              section5CustomEnabled={agSection5CustomEnabled}
              section5CustomText={agSection5CustomText}
            />
          </div>

          {/* Saved Agreements List */}
          {agreements.length > 0 && (
            <div className="app-card overflow-hidden">
              <div className="px-4 py-3 border-b border-border bg-slate-50/70 flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-foreground">
                  Saved Supply Agreements ({agreements.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border bg-slate-50/50 text-[11px] uppercase text-muted-foreground font-semibold">
                      <th className="px-3 py-2 text-left">Contract #</th>
                      <th className="px-3 py-2 text-left">Date</th>
                      <th className="px-3 py-2 text-left">Customer (ገዢ)</th>
                      <th className="px-3 py-2 text-left">Prices (10 / 15 / 20 / 24)</th>
                      <th className="px-3 py-2 text-left">Transport</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {agreements.map((ag) => (
                      <tr key={ag.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {ag.contract_no}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-semibold">
                          {formatLetterDate(ag.date, "am")}
                        </td>
                        <td className="px-3 py-2.5 font-bold">
                          {ag.customer_name || "—"}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">
                          {[ag.price_hcb_10 || "-", ag.price_hcb_15 || "-", ag.price_hcb_20 || "-", ag.price_hcb_24 || "-"].join(" / ")}
                        </td>
                        <td className="px-3 py-2.5 text-[11px]">
                          {ag.transport_included
                            ? "ተካትቷል (Included)"
                            : ag.transport_excluded
                            ? "አልተካተተም (Excluded)"
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintingAgreement(ag)}
                              className="px-2 py-1 rounded bg-slate-900 hover:bg-black text-white text-xs font-bold cursor-pointer"
                            >
                              Print
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLoadAgreement(ag)}
                              className="px-2 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteAgreementId(ag.id)}
                              className="px-2 py-1 rounded border border-border text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Official Letter Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60">
          <div
            className="glass-popup w-full max-w-3xl my-auto max-h-[92vh] flex flex-col bg-white rounded border border-slate-400 text-foreground overflow-hidden"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 border-b border-border bg-slate-50">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black">
                    {editingId ? "Edit Official Letter" : "New Official Letter"}
                  </h3>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                    {draftRecovered ? "Draft Restored" : "Auto-Saved"}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Official letterhead composer with Amharic / English formatting
                </p>
              </div>
              <div className="flex items-center gap-2">
                {/* Language Switcher */}
                <div
                  className="inline-flex rounded border border-slate-300 bg-white p-0.5"
                  role="group"
                  aria-label="Letter language"
                >
                  <button
                    type="button"
                    onClick={() => handleLanguageSwitch("am")}
                    className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                      language === "am"
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    አማርኛ (Amharic)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLanguageSwitch("en")}
                    className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                      language === "en"
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    English
                  </button>
                </div>

                <button
                  type="button"
                  onClick={closeLetterModal}
                  className="px-2.5 py-1 rounded border border-border text-xs font-bold text-foreground hover:bg-slate-100 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              {/* Quick Letter Templates (Amharic & English) + Blank Letterhead */}
              <div className="p-3 rounded border border-slate-300 bg-slate-50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
                    {isAm ? "ፈጣን የደብዳቤ ናሙናዎች (Quick Templates)" : "Quick Letter Templates"}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {isAm ? "አማርኛ / English ይምረጡ" : "Fills in active language"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {OFFICIAL_LETTER_TEMPLATES.map((tpl) => {
                    const isSelected = activeTemplateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl.id)}
                        className={`px-2.5 py-1 rounded border text-[11px] font-bold transition cursor-pointer ${
                          isSelected
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white text-slate-800 border-slate-300 hover:bg-slate-100"
                        }`}
                      >
                        {isAm ? tpl.labelAm : tpl.labelEn}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      closeLetterModal();
                      handleOpenBlankLetterhead(language, refNo, letterDate);
                    }}
                    className="px-2.5 py-1 rounded border border-slate-900 bg-white text-slate-900 hover:bg-slate-900 hover:text-white text-[11px] font-bold transition cursor-pointer"
                  >
                    {isAm ? "ባዶ ደብዳቤ (መ.ቁ እና ቀን ብቻ)" : "Blank Letterhead (Ref # & Date Only)"}
                  </button>
                </div>
              </div>

              {/* Ref No, Date, Font Size */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="app-label">
                    {isAm ? "መ.ቁ (Ref No) *" : "Ref No *"}
                  </label>
                  <input
                    type="text"
                    required
                    value={refNo}
                    onChange={(e) => setRefNo(e.target.value)}
                    placeholder={isAm ? "ፍብ/001/019" : "FIB/001/019"}
                    className="app-input font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="app-label">
                    {isAm ? "ቀን (Date) *" : "Date *"}
                  </label>
                  <EthiopianDateInput value={letterDate} onChange={handleDateChange} compact />
                </div>
                <div>
                  <label className="app-label">Font Size</label>
                  <select
                    value={fontSize}
                    onChange={(e) => setFontSize(normalizeFontSize(e.target.value))}
                    className="app-input font-bold"
                  >
                    {LETTER_FONT_SIZE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Recipient Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="app-label">
                    {isAm ? "ለ (Recipient Name / Contact)" : "To (Recipient Name / Contact)"}
                  </label>
                  <AutocompleteInput<SavedCustomerSuggestion>
                    placeholder="Type customer or contact name..."
                    value={recipientName}
                    onChange={setRecipientName}
                    items={savedCustomerSuggestions}
                    getPrimaryLabel={(c) => c.name}
                    getSearchText={(c) => `${c.name} ${c.phone} ${c.address}`}
                    getMetaChips={(c) => [
                      { label: "Phone", value: c.phone },
                      { label: "Address", value: c.address },
                    ]}
                    onSelect={applyCustomerSuggestion}
                    className="app-input font-semibold"
                  />
                </div>
                <div>
                  <label className="app-label">Recipient Organization</label>
                  <input
                    type="text"
                    placeholder={isAm ? "የድርጅቱ ስም..." : "Organization / Company..."}
                    value={recipientOrganization}
                    onChange={(e) => setRecipientOrganization(e.target.value)}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">Recipient Address / Location</label>
                  <input
                    type="text"
                    placeholder={isAm ? "አድራሻ / ከተማ..." : "City / Sub-city / Location..."}
                    value={recipientAddress}
                    onChange={(e) => setRecipientAddress(e.target.value)}
                    className="app-input"
                  />
                </div>
              </div>

              {/* Subject Line */}
              <div>
                <label className="app-label">
                  {isAm ? "ጉዳዩ (Subject Line) *" : "Subject Line *"}
                </label>
                <input
                  type="text"
                  required
                  placeholder={isAm ? "የደብዳቤው ርዕስ / ጉዳይ..." : "Enter letter subject..."}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="app-input font-bold"
                />
              </div>

              {/* Salutation & Closing */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Salutation</label>
                  <select
                    value={salutation}
                    onChange={(e) => setSalutation(e.target.value)}
                    className="app-input font-semibold"
                  >
                    {LETTER_SALUTATIONS.map((opt) => (
                      <option key={opt.en} value={opt[language]}>
                        {opt[language]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="app-label">Closing Signoff</label>
                  <select
                    value={closing}
                    onChange={(e) => setClosing(e.target.value)}
                    className="app-input font-semibold"
                  >
                    {LETTER_CLOSINGS.map((opt) => (
                      <option key={opt.en} value={opt[language]}>
                        {opt[language]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Letter Body Paragraphs */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="app-label m-0">
                    Letter Body Paragraphs *
                  </label>
                  <span className="text-[10px] text-muted-foreground font-semibold">
                    Separate paragraphs with a blank line · Previewing {fontSize}px
                  </span>
                </div>
                <textarea
                  rows={15}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={
                    isAm
                      ? "የደብዳቤውን ሙሉ ጽሑፍ እዚህ ይጻፉ...\n\nአዲስ አንቀጽ ለመጀመር አንድ ባዶ መስመር ይተዉ።"
                      : "Write the official letter body here...\n\nLeave a blank line between paragraphs."
                  }
                  className={`w-full rounded border border-slate-400 bg-white p-3 leading-relaxed text-slate-950 focus:border-slate-900 focus:outline-1 focus:outline-slate-900 ${LETTER_FONT_SIZE_CLASSES[fontSize]}`}
                />
              </div>
            </div>

            <div className="p-4 border-t border-border bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" type="button" onClick={closeLetterModal}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => saveLetter(false)}
                className="font-bold"
              >
                Save Letter
              </Button>
              <Button
                type="button"
                onClick={() => saveLetter(true)}
                className="bg-slate-900 hover:bg-black text-white font-bold"
              >
                Save &amp; Print
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Letter Modal */}
      {printingLetter && (
        <OfficialLetterModal
          letter={printingLetter}
          onUpdateFontSize={handleUpdatePreviewFontSize}
          onClose={() => setPrintingLetter(null)}
        />
      )}

      {/* Printable Supply Agreement Modal */}
      {printingAgreement && (
        <SupplyAgreementModal
          agreement={printingAgreement}
          onUpdateFontSize={handleUpdateAgreementPreviewFontSize}
          onClose={() => setPrintingAgreement(null)}
        />
      )}

      {/* Delete Letter Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Delete Official Letter?"
        description="Are you sure you want to delete this saved official letter?"
        onConfirm={() => {
          if (deleteId) {
            setLetters((prev) => prev.filter((l) => l.id !== deleteId));
            notifySuccess("Official letter deleted.");
            setDeleteId(null);
          }
        }}
      />

      {/* Delete Agreement Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteAgreementId)}
        onOpenChange={(open) => !open && setDeleteAgreementId(null)}
        title="Delete Supply Agreement?"
        description="Are you sure you want to delete this saved supply agreement?"
        onConfirm={() => {
          if (deleteAgreementId) {
            setAgreements((prev) => prev.filter((a) => a.id !== deleteAgreementId));
            if (agEditingId === deleteAgreementId) {
              setAgEditingId(null);
            }
            notifySuccess("Supply agreement deleted.");
            setDeleteAgreementId(null);
          }
        }}
      />
    </div>
  );
}
