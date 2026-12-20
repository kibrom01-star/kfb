/**
 * Ethiopian Calendar (የኢትዮጵያ ዘመን አቆጣጠር) Utilities
 * Provides exact bidirectional conversion between Gregorian (GC) and Ethiopian (EC) dates.
 * Ethiopian calendar consists of 13 months: 12 months of 30 days and 1 month (Pagume) of 5 or 6 days.
 */

export interface EthiopianDate {
  year: number; // e.g. 2017
  month: number; // 1 to 13
  day: number; // 1 to 30 (or 1 to 6 for Pagume)
}

export interface EthiopianMonthInfo {
  index: number;
  nameEn: string;
  nameAm: string;
  shortEn: string;
  approxGregorian: string;
}

export const ETHIOPIAN_MONTHS: EthiopianMonthInfo[] = [
  { index: 1, nameEn: "Meskerem", nameAm: "መስከረም", shortEn: "Mes", approxGregorian: "Sep - Oct" },
  { index: 2, nameEn: "Tikimt", nameAm: "ጥቅምት", shortEn: "Tik", approxGregorian: "Oct - Nov" },
  { index: 3, nameEn: "Hidar", nameAm: "ኅዳር", shortEn: "Hid", approxGregorian: "Nov - Dec" },
  { index: 4, nameEn: "Tahsas", nameAm: "ታኅሣሥ", shortEn: "Tah", approxGregorian: "Dec - Jan" },
  { index: 5, nameEn: "Tir", nameAm: "ጥር", shortEn: "Tir", approxGregorian: "Jan - Feb" },
  { index: 6, nameEn: "Yakatit", nameAm: "የካቲት", shortEn: "Yak", approxGregorian: "Feb - Mar" },
  { index: 7, nameEn: "Megabit", nameAm: "መጋቢት", shortEn: "Meg", approxGregorian: "Mar - Apr" },
  { index: 8, nameEn: "Miazia", nameAm: "ሚያዝያ", shortEn: "Mia", approxGregorian: "Apr - May" },
  { index: 9, nameEn: "Ginbot", nameAm: "ግንቦት", shortEn: "Gin", approxGregorian: "May - Jun" },
  { index: 10, nameEn: "Sene", nameAm: "ሰኔ", shortEn: "Sen", approxGregorian: "Jun - Jul" },
  { index: 11, nameEn: "Hamle", nameAm: "ሐምሌ", shortEn: "Ham", approxGregorian: "Jul - Aug" },
  { index: 12, nameEn: "Nehase", nameAm: "ነሐሴ", shortEn: "Neh", approxGregorian: "Aug - Sep" },
  { index: 13, nameEn: "Pagume", nameAm: "ጳጉሜ", shortEn: "Pag", approxGregorian: "Sep (5-6 d)" },
];

/**
 * Converts a Gregorian Date to Julian Day Number (JDN)
 */
export function gregorianToJDN(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

/**
 * Converts Julian Day Number (JDN) to Ethiopian Date
 */
export function jdnToEthiopian(jdn: number): EthiopianDate {
  const r = (jdn - 1723856) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year = 4 * Math.floor((jdn - 1723856) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  return { year, month, day };
}

/**
 * Converts an ISO date string (YYYY-MM-DD) or Date object to Ethiopian Date safely
 */
export function toEthiopianDate(dateInput: string | Date | undefined | null): EthiopianDate {
  if (!dateInput) {
    const now = new Date();
    return toEthiopianDate(now);
  }

  let y: number;
  let m: number;
  let d: number;

  try {
    if (typeof dateInput === "string") {
      const clean = dateInput.trim();
      const parts = clean.split("T")[0].split("-");
      if (parts.length >= 3 && !isNaN(parseInt(parts[0], 10)) && !isNaN(parseInt(parts[1], 10)) && !isNaN(parseInt(parts[2], 10))) {
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        d = parseInt(parts[2], 10);
      } else {
        const dt = new Date(clean);
        if (isNaN(dt.getTime())) {
          const fallback = new Date();
          y = fallback.getFullYear();
          m = fallback.getMonth() + 1;
          d = fallback.getDate();
        } else {
          y = dt.getFullYear();
          m = dt.getMonth() + 1;
          d = dt.getDate();
        }
      }
    } else if (dateInput instanceof Date) {
      if (isNaN(dateInput.getTime())) {
        const fallback = new Date();
        y = fallback.getFullYear();
        m = fallback.getMonth() + 1;
        d = fallback.getDate();
      } else {
        y = dateInput.getFullYear();
        m = dateInput.getMonth() + 1;
        d = dateInput.getDate();
      }
    } else {
      const fallback = new Date();
      y = fallback.getFullYear();
      m = fallback.getMonth() + 1;
      d = fallback.getDate();
    }
  } catch {
    const fallback = new Date();
    y = fallback.getFullYear();
    m = fallback.getMonth() + 1;
    d = fallback.getDate();
  }

  const jdn = gregorianToJDN(y, m, d);
  return jdnToEthiopian(jdn);
}

/**
 * Formats an Ethiopian Date to friendly string, e.g. "ጥቅምት 8, 2019 ዓ.ም." or "Tikimt 8, 2019 E.C."
 * Fully safe against strings, numbers, objects, or nulls.
 */
export function formatEthiopianDate(
  dateInput: string | Date | EthiopianDate | undefined | null,
  lang: "am" | "en" = "en"
): string {
  let eth: EthiopianDate;
  if (!dateInput) {
    eth = toEthiopianDate(new Date());
  } else if (
    dateInput !== null &&
    typeof dateInput === "object" &&
    !Array.isArray(dateInput) &&
    !(dateInput instanceof Date) &&
    "year" in (dateInput as any) &&
    "month" in (dateInput as any) &&
    "day" in (dateInput as any)
  ) {
    eth = dateInput as EthiopianDate;
  } else {
    eth = toEthiopianDate(dateInput as string | Date);
  }

  const mInfo = ETHIOPIAN_MONTHS[eth.month - 1] || ETHIOPIAN_MONTHS[0];
  if (lang === "am") {
    return `${mInfo.nameAm} ${eth.day}, ${eth.year} ዓ.ም.`;
  }
  return `${mInfo.nameEn} ${eth.day}, ${eth.year} E.C.`;
}

/**
 * Formats a date with both Gregorian and Ethiopian representation
 * e.g. "28/10/2026 (ጥቅምት 18, 2019 ዓ.ም.)"
 */
export function formatDateWithEthiopian(
  dateInput: string | Date | undefined | null,
  lang: "am" | "en" = "en"
): string {
  if (!dateInput) return "-";
  const ethFormatted = formatEthiopianDate(dateInput, lang);
  return `${ethFormatted}`;
}

/**
 * Returns month name for a given 1-based month index
 */
export function getEthiopianMonthName(monthIndex: number, lang: "am" | "en" = "en"): string {
  const m = ETHIOPIAN_MONTHS[monthIndex - 1];
  if (!m) return `Month ${monthIndex}`;
  return lang === "am" ? `${m.nameAm} (${m.nameEn})` : `${m.nameEn} (${m.nameAm})`;
}

/**
 * Converts Ethiopian Date to Julian Day Number
 */
export function ethiopianToJDN(year: number, month: number, day: number): number {
  return 1723856 + 365 * year + Math.floor(year / 4) + 30 * (month - 1) + day - 1;
}

/**
 * Converts JDN to Gregorian Date (YYYY-MM-DD)
 */
export function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const l = jdn + 68569;
  const n = Math.floor((4 * l) / 146097);
  const l2 = l - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l2 + 1)) / 1461001);
  const l3 = l2 - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l3) / 2447);
  const day = l3 - Math.floor((2447 * j) / 80);
  const l4 = Math.floor(j / 11);
  const month = j + 2 - 12 * l4;
  const year = 100 * (n - 49) + i + l4;
  return { year, month, day };
}

/**
 * Checks if an Ethiopian year is a leap year (every 4 years)
 */
export function isLeapEthiopianYear(year: number): boolean {
  return year % 4 === 3;
}

/**
 * Returns total days in a given Ethiopian month and year
 */
export function getDaysInEthiopianMonth(year: number, month: number): number {
  if (month >= 1 && month <= 12) {
    return 30;
  }
  if (month === 13) {
    return isLeapEthiopianYear(year) ? 6 : 5;
  }
  return 30;
}

/**
 * Converts Ethiopian Date to Gregorian ISO date string YYYY-MM-DD
 */
export function ethiopianToISODate(year: number, month: number, day: number): string {
  const jdn = ethiopianToJDN(year, month, day);
  const g = jdnToGregorian(jdn);
  const mm = String(g.month).padStart(2, "0");
  const dd = String(g.day).padStart(2, "0");
  return `${g.year}-${mm}-${dd}`;
}

/**
 * Parses Ethiopian date input string
 */
export function parseEthiopianDate(input: string): EthiopianDate | null {
  if (!input) return null;
  const parts = input.trim().split(/[\/\-\.\s]+/);
  if (parts.length >= 3) {
    const y = parseInt(parts[2].length === 4 ? parts[2] : parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2].length === 4 ? parts[0] : parts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return { year: y, month: m, day: d };
    }
  }
  return null;
}
