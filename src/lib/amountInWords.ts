/**
 * Utility for converting numeric currency values into English written words
 * for printable invoices and receipts.
 */

const ENGLISH_ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const ENGLISH_TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function convertUnderThousandEnglish(num: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(num / 100);
  const rem = num % 100;

  if (hundreds > 0) {
    parts.push(`${ENGLISH_ONES[hundreds]} Hundred`);
  }

  if (rem >= 20) {
    const tens = Math.floor(rem / 10);
    const ones = rem % 10;
    parts.push(ones > 0 ? `${ENGLISH_TENS[tens]}-${ENGLISH_ONES[ones]}` : ENGLISH_TENS[tens]);
  } else if (rem > 0) {
    parts.push(ENGLISH_ONES[rem]);
  }

  return parts.join(" ");
}

export function amountInEnglishWords(amount: number): string {
  const val = Math.round(Number(amount) * 100) / 100;
  if (!val || val === 0) return "Zero Birr Only";

  const integerPart = Math.floor(Math.abs(val));
  const cents = Math.round((Math.abs(val) - integerPart) * 100);

  const parts: string[] = [];

  const billions = Math.floor(integerPart / 1_000_000_000);
  let rem = integerPart % 1_000_000_000;
  if (billions > 0) parts.push(`${convertUnderThousandEnglish(billions)} Billion`);

  const millions = Math.floor(rem / 1_000_000);
  rem = rem % 1_000_000;
  if (millions > 0) parts.push(`${convertUnderThousandEnglish(millions)} Million`);

  const thousands = Math.floor(rem / 1_000);
  rem = rem % 1_000;
  if (thousands > 0) parts.push(`${convertUnderThousandEnglish(thousands)} Thousand`);

  if (rem > 0) parts.push(convertUnderThousandEnglish(rem));

  let text = parts.join(" ").trim();
  if (!text) text = "Zero";
  text += " Birr";

  if (cents > 0) {
    text += ` and ${cents}/100 Cents`;
  } else {
    text += " Only";
  }

  return text;
}
