import type { AgreementFontSize, LetterFontSize, LetterLanguage, OfficialLetter, SupplyAgreement } from "../types";
import { ETHIOPIAN_MONTHS, toEthiopianDate } from "./ethiopianCalendar";
import { todayISO } from "./format";

export const OFFICIAL_LETTERS_STORAGE_KEY = "app_official_letters_v1";
export const SUPPLY_AGREEMENTS_STORAGE_KEY = "app_supply_agreements_v1";

export const LETTER_FONT_SIZE_OPTIONS: Array<{ value: LetterFontSize; label: string }> = [
  { value: 12, label: "12px (Small)" },
  { value: 14, label: "14px (Normal)" },
  { value: 16, label: "16px (Medium)" },
  { value: 18, label: "18px (Large)" },
  { value: 20, label: "20px (Extra Large)" },
];

export const AGREEMENT_FONT_SIZE_OPTIONS: Array<{ value: AgreementFontSize; label: string }> = [
  { value: 12, label: "12px (Small)" },
  { value: 14, label: "14px (Normal)" },
  { value: 16, label: "16px (Medium)" },
  { value: 18, label: "18px (Large)" },
];

export const LETTER_FONT_SIZE_CLASSES: Record<LetterFontSize, string> = {
  12: "text-[12px]",
  14: "text-[14px]",
  16: "text-[16px]",
  18: "text-[18px]",
  20: "text-[20px]",
};

export const LETTER_SALUTATIONS = [
  { en: "Dear Sir/Madam,", am: "ለተከበሩ አቶ/ወይዘሮ፣" },
  { en: "Dear Sir,", am: "ለተከበሩ አቶ፣" },
  { en: "Dear Madam,", am: "ለተከበሩ ወይዘሮ፣" },
  { en: "Dear Management,", am: "ለተከበሩ የድርጅቱ አመራር፣" },
] as const;

export const LETTER_CLOSINGS = [
  { en: "Sincerely,", am: "ከሰላምታ ጋር፣" },
  { en: "Yours faithfully,", am: "ከታላቅ አክብሮት ጋር፣" },
] as const;

export function normalizeFontSize(val: unknown): LetterFontSize {
  const num = Number(val);
  if (num === 12 || num === 14 || num === 16 || num === 18 || num === 20) {
    return num;
  }
  return 14;
}

export function normalizeAgreementFontSize(val: unknown): AgreementFontSize {
  const num = Number(val);
  if (num === 12 || num === 14 || num === 16 || num === 18) {
    return num;
  }
  return 12;
}

export function mapSalutationForLanguage(current: string, targetLang: LetterLanguage): string {
  const trimmed = (current || "").trim();
  const match = LETTER_SALUTATIONS.find((s) => s.am === trimmed || s.en === trimmed);
  if (match) return match[targetLang];
  return LETTER_SALUTATIONS[0][targetLang];
}

export function mapClosingForLanguage(current: string, targetLang: LetterLanguage): string {
  const trimmed = (current || "").trim();
  const match = LETTER_CLOSINGS.find((c) => c.am === trimmed || c.en === trimmed);
  if (match) return match[targetLang];
  return LETTER_CLOSINGS[0][targetLang];
}

export function switchRefNoLanguage(refNo: string, targetLang: LetterLanguage): string {
  const trimmed = (refNo || "").trim();
  if (!trimmed) return trimmed;
  if (targetLang === "en") {
    if (/^ፍብ(?=\/|$)/.test(trimmed)) {
      return trimmed.replace(/^ፍብ/, "FIB");
    }
    if (/^fib(?=\/|$)/i.test(trimmed)) {
      return trimmed.replace(/^fib/i, "FIB");
    }
    return trimmed;
  }
  if (/^fib(?=\/|$)/i.test(trimmed)) {
    return trimmed.replace(/^fib/i, "ፍብ");
  }
  return trimmed;
}

export function getNextLetterRefNo(
  existingLetters: OfficialLetter[],
  lang: LetterLanguage,
  dateISO?: string
): string {
  const eth = toEthiopianDate(dateISO || todayISO());
  const yearSuffix = String(eth.year).slice(-3).padStart(3, "0");
  let maxSeq = 0;

  for (const letter of existingLetters) {
    const ref = (letter.ref_no || "").trim();
    const match = ref.match(/^(?:ፍብ|FIB)\/(\d+)(?:\/\d+)?$/i);
    if (match) {
      const seq = parseInt(match[1], 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  const nextSeq = String(maxSeq + 1).padStart(3, "0");
  const prefix = lang === "am" ? "ፍብ" : "FIB";
  return `${prefix}/${nextSeq}/${yearSuffix}`;
}

export function getNextAgreementContractNo(
  existingAgreements: SupplyAgreement[],
  dateISO?: string
): string {
  const eth = toEthiopianDate(dateISO || todayISO());
  const yearSuffix = String(eth.year).slice(-3).padStart(3, "0");
  let maxSeq = 0;

  for (const ag of existingAgreements) {
    const ref = (ag.contract_no || "").trim();
    const match = ref.match(/^(?:ውል|AGR|ፍብ|FIB)\/(\d+)(?:\/\d+)?$/i);
    if (match) {
      const seq = parseInt(match[1], 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  const nextSeq = String(maxSeq + 1).padStart(3, "0");
  return `ውል/${nextSeq}/${yearSuffix}`;
}

export function updateRefNoYearForDate(refNo: string, dateISO: string): string {
  const trimmed = (refNo || "").trim();
  const match = trimmed.match(/^(ፍብ|FIB)\/(\d+)\/(\d{3})$/i);
  if (!match) return refNo;
  const eth = toEthiopianDate(dateISO || todayISO());
  const yearSuffix = String(eth.year).slice(-3).padStart(3, "0");
  const prefix = match[1].toUpperCase() === "FIB" ? "FIB" : "ፍብ";
  return `${prefix}/${match[2]}/${yearSuffix}`;
}

export function formatLetterDate(dateISO: string, lang: LetterLanguage): string {
  if (!dateISO) return "-";
  if (lang === "am") {
    const eth = toEthiopianDate(dateISO);
    const mInfo = ETHIOPIAN_MONTHS[eth.month - 1] || ETHIOPIAN_MONTHS[0];
    return `${mInfo.nameAm} ${eth.day} ${eth.year} ዓ.ም`;
  }
  try {
    const normalized = dateISO.length === 10 ? `${dateISO}T12:00:00` : dateISO;
    const d = new Date(normalized);
    if (isNaN(d.getTime())) return dateISO;
    return d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  } catch {
    return dateISO;
  }
}

export function splitLetterParagraphs(body: string): string[] {
  return (body || "")
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function tokenizeParagraphForSplit(paragraph: string): string[] {
  const tokens = paragraph.match(/[^\s፡]+(?:፡\s*|\s*)/g);
  return tokens && tokens.length > 0 ? tokens : [paragraph];
}

export interface OfficialLetterTemplateContent {
  subject: string;
  salutation: string;
  body: string;
  closing: string;
}

export interface OfficialLetterTemplate {
  id: string;
  labelAm: string;
  labelEn: string;
  am: OfficialLetterTemplateContent;
  en: OfficialLetterTemplateContent;
}

export const OFFICIAL_LETTER_TEMPLATES: OfficialLetterTemplate[] = [
  {
    id: "price_update",
    labelAm: "የዋጋ ማሻሻያ ማሳወቂያ",
    labelEn: "Price Update Notice",
    am: {
      subject: "የብሎኬት የሽያጭ ዋጋ ማሻሻያ ስለማሳወቅ",
      salutation: "ለተከበሩ አቶ/ወይዘሮ፣",
      body: `ከድርጅታችን ጋር በመስራትዎ እያመሰገንን፣ በአሁኑ ወቅት በሲሚንቶ፣ በፑሚስ፣ በትራንስፖርት እና በሌሎች የግብዓት ዋጋዎች ላይ በተከሰተው ከፍተኛ ጭማሪ ምክንያት የምርት ዋጋችንን ማስተካከል አስፈላጊ ሆኖ ተገኝቷል።

በዚህም መሠረት ከ [ቀን] ጀምሮ የአንድ ብሎኬት መሸጫ ዋጋ እንደሚከተለው መስተካከሉን በአክብሮት እናሳውቃለን፡-
- 20 ሴ.ሜ ብሎኬት (HCB 20)፡ [ዋጋ] ብር (ተ.እ.ታ ሳይጨምር / ጨምሮ)
- 15 ሴ.ሜ ብሎኬት (HCB 15)፡ [ዋጋ] ብር (ተ.እ.ታ ሳይጨምር / ጨምሮ)
- 10 ሴ.ሜ ብሎኬት (HCB 10)፡ [ዋጋ] ብር (ተ.እ.ታ ሳይጨምር / ጨምሮ)

ለቀጣይ ትዕዛዞች እና ተጨማሪ ማብራሪያ በስልክ ቁጥራችን እንድታገኙን እየጠየቅን፣ ለመልካም ትብብርዎ ከልብ እናመሰግናለን።`,
      closing: "ከሰላምታ ጋር፣",
    },
    en: {
      subject: "Notice of Hollow Concrete Block (HCB) Price Revision",
      salutation: "Dear Sir/Madam,",
      body: `We sincerely thank you for your continued business and partnership with our factory. Due to recent increases in raw material costs—particularly cement, pumice, and transportation—we are revising our unit selling prices to maintain consistent product quality.

Effective from [Effective Date], the updated unit prices per block will be as follows:
- HCB 20cm Block: ETB [Price] per piece ([Excl./Incl.] VAT)
- HCB 15cm Block: ETB [Price] per piece ([Excl./Incl.] VAT)
- HCB 10cm Block: ETB [Price] per piece ([Excl./Incl.] VAT)

Orders confirmed and paid prior to the effective date will be honored at the previous rate. Please contact our sales office for new quotations or scheduling.`,
      closing: "Sincerely,",
    },
  },
  {
    id: "credit_reminder",
    labelAm: "የዱቤ ክፍያ ማስታወሻ",
    labelEn: "Credit Payment Reminder",
    am: {
      subject: "ያልተከፈለ የብሎኬት ሽያጭ ቀሪ ሂሳብ ስለማስታወስ",
      salutation: "ለተከበሩ አቶ/ወይዘሮ፣",
      body: `ከድርጅታችን በደረሰኝ ቁጥር [የደረሰኝ ቁጥር] በቀን [ቀን] የተረከቡት የብሎኬት ምርት ጠቅላላ ዋጋ [ጠቅላላ ገንዘብ] ብር ሲሆን፣ እስካሁን [የተከፈለ] ብር ተከፍሎ ቀሪ [ቀሪ ሂሳብ] ብር ያልተከፈለ መሆኑን ከሂሳብ መዝገባችን ለማረጋገጥ ችለናል።

በመሆኑም የስራ ሂደታችንን እና የግብዓት አቅርቦታችንን በአግባቡ ለማስቀጠል እንችል ዘንድ፣ ቀሪውን [ቀሪ ሂሳብ] ብር በ [ቀን] ድረስ በጥሬ ገንዘብ ወይም በባንክ ሂሳባችን ገቢ እንዲያደርጉልን በአክብሮት እንጠይቃለን።

ክፍያውን አስቀድመው ከፈጸሙ እባክዎን የክፍያ ማረጋገጫ ደረሰኙን እንዲልኩልን እናሳስባለን።`,
      closing: "ከታላቅ አክብሮት ጋር፣",
    },
    en: {
      subject: "Friendly Reminder Regarding Outstanding Balance Settlement",
      salutation: "Dear Sir/Madam,",
      body: `This is a polite reminder regarding your credit account with our factory. Per our records for Invoice/Order #[Reference No.] dated [Date], a remaining balance of ETB [Outstanding Amount] is currently due out of the total invoiced amount of ETB [Total Amount].

We kindly request that you arrange settlement of ETB [Outstanding Amount] on or before [Due Date] via cash or bank transfer so we can continue smooth supply for your upcoming project requirements.

If payment has already been made, please share the bank transfer slip or receipt reference with our finance desk. Thank you for your prompt attention and continued cooperation.`,
      closing: "Yours faithfully,",
    },
  },
  {
    id: "delivery_confirmation",
    labelAm: "የምርት አቅርቦት ማረጋገጫ",
    labelEn: "Delivery Confirmation",
    am: {
      subject: "የብሎኬት ምርት ሙሉ በሙሉ መቅረቡን ስለማረጋገጥ",
      salutation: "ለተከበሩ የድርጅቱ አመራር፣",
      body: `ከድርጅታችሁ ጋር በትዕዛዝ ቁጥር [ትዕዛዝ ቁጥር] በተደረገው ስምምነት መሠረት፣ ለ [ፕሮጀክት / ሳይት ስም] ሳይት የተመደበው የብሎኬት ምርት በአግባቡ ተጭኖ መድረሱን እናሳውቃለን።

የቀረበው ምርት ዝርዝር፡-
- የብሎኬት ዓይነት፡ [20 ሴ.ሜ / 15 ሴ.ሜ] ብሎኬት
- ጠቅላላ ብዛት፡ [ብዛት] ፍሬ
- የመኪና ታርጋ / ጉዞዎች፡ [ታርጋ ቁጥር]

ምርቱ የተፈለገውን የጥራት ደረጃ የጠበቀ መሆኑን እያረጋገጥን፣ ለቀጣይ የግንባታ ምዕራፎችም አብረን ለመስራት ዝግጁ መሆናችንን እንገልጻለን።`,
      closing: "ከሰላምታ ጋር፣",
    },
    en: {
      subject: "Confirmation of Hollow Concrete Block Delivery & Supply",
      salutation: "Dear Management,",
      body: `We write to formally confirm the supply and delivery of Hollow Concrete Blocks (HCB) under Order #[Order No.] to your project site at [Delivery Location].

Summary of Delivered Materials:
- Block Specification: [HCB 20cm / HCB 15cm]
- Total Quantity Delivered: [Quantity] pcs
- Delivery Period / Trips: [Date(s) / Truck Plate(s)]

All dispatched blocks passed our standard vibration-compaction and curing inspection prior to loading. Please let us know if your engineering or site team requires additional quantities or dispatch schedules.`,
      closing: "Sincerely,",
    },
  },
  {
    id: "tender_cover",
    labelAm: "የጨረታ ማቅረቢያ ሸኚ ደብዳቤ",
    labelEn: "Tender Cover Letter",
    am: {
      subject: "የብሎኬት አቅርቦት ጨረታ ሰነድ እና የዋጋ ማቅረቢያ ሸኚ ደብዳቤ",
      salutation: "ለተከበሩ የድርጅቱ አመራር፣",
      body: `ድርጅታችሁ ለ [ፕሮጀክት ስም] ያወጣውን የብሎኬት (HCB) ግዥ ጨረታ መሠረት በማድረግ፣ የድርጅታችንን የዋጋ ማቅረቢያ (Proforma Invoice)፣ የንግድ ፈቃድ እና ተያያዥ የብቃት ማረጋገጫ ሰነዶችን ከዚህ ሸኚ ደብዳቤ ጋር አያይዘን አቅርበናል።

ፋብሪካችን በዘመናዊ የብሎኬት ማምረቻ ማሽኖች በመታገዝ በቂ የማምረት አቅም ያለው ሲሆን፣ የተጠየቀውን መጠን በተቀመጠው የጥራት ደረጃ እና የጊዜ ገደብ ውስጥ ለማቅረብ ሙሉ ዝግጁነት አለን።

ለጨረታው ግምገማ ተጨማሪ መረጃ ወይም የፋብሪካ ጉብኝት ካስፈለገ በማንኛውም ጊዜ ዝግጁ መሆናችንን በአክብሮት እንገልጻለን።`,
      closing: "ከታላቅ አክብሮት ጋር፣",
    },
    en: {
      subject: "Submission of Quotation and Tender Documents for HCB Supply",
      salutation: "Dear Management,",
      body: `In response to your invitation for the supply of Hollow Concrete Blocks (HCB) for [Project Name], we are pleased to submit our formal quotation (Proforma Invoice #[Proforma No.]) along with our valid business license, TIN registration, and supporting company documents.

Our manufacturing facility operates multiple block-press production lines with sufficient daily output capacity and strict curing standards to guarantee timely delivery of your full requirement.

We remain at your disposal for any technical clarifications, sample block inspection, or factory site visit during your evaluation process.`,
      closing: "Yours faithfully,",
    },
  },
  {
    id: "official_confirmation",
    labelAm: "አጠቃላይ የማረጋገጫ / የትብብር ደብዳቤ",
    labelEn: "General Official / Confirmation Letter",
    am: {
      subject: "ጉዳዩን በተመለከተ የተሰጠ ማረጋገጫ",
      salutation: "ለተከበሩ አቶ/ወይዘሮ፣",
      body: `ይህ ደብዳቤ የተጻፈው [ጉዳዩን/ስምምነቱን ይግለጹ] በተመለከተ ድርጅታችን ያለውን አቋም እና ማረጋገጫ ለመግለጽ ነው።

[ዝርዝር መረጃ፣ መጠን፣ ቀን ወይም የስምምነት ነጥቦችን እዚህ ያስገቡ።]

ከላይ የተገለጸው ትክክለኛ መሆኑን እያረጋገጥን፣ ለተጨማሪ ማብራሪያ በፋብሪካችን ስልክ ቁጥር እንድታገኙን በአክብሮት እንጠይቃለን።`,
      closing: "ከሰላምታ ጋር፣",
    },
    en: {
      subject: "Official Confirmation and Statement",
      salutation: "Dear Sir/Madam,",
      body: `This letter serves as official confirmation regarding [State purpose, account, or agreement details].

[Provide specific reference numbers, dates, quantities, or authorization details here.]

Should your office require any further documentation or verification, please do not hesitate to contact our administration office directly.`,
      closing: "Sincerely,",
    },
  },
];
