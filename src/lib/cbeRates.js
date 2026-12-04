// src/lib/cbeRates.js
//
// Parser for the Central Bank of Egypt's own exchange-rates page
// (https://www.cbe.org.eg/ar/economic-research/statistics/cbe-exchange-rates).
// The bank publishes no public API or webhook — its rates page is a
// server-rendered table (currency | buy | sell) headed by the table's
// date ("تاريخ: DD/MM/YYYY"). Pure string parsing, no dependencies,
// so the cron route and tests share exactly the same logic.

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
function toLatinDigits(text) {
  return String(text).replace(/[٠-٩]/g, (ch) => ARABIC_INDIC.indexOf(ch));
}

function cellText(fragment) {
  return toLatinDigits(String(fragment).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/**
 * @param {string} html the CBE exchange-rates page
 * @returns {{ rate: number, rateDate: string } | null}
 *   the USD sell rate at the bank's full published precision and the
 *   table date as YYYY-MM-DD — or null when the page shape is not
 *   recognized (the caller treats that as a failed run, never guesses).
 */
export function parseCbeUsdSellRate(html) {
  if (typeof html !== "string" || !html) return null;

  const dateMatch = html.match(/تاريخ:\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!dateMatch) return null;
  const [, dd, mm, yyyy] = dateMatch;
  const rateDate = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;

  // The USD row: دولار أمريكى (the ى/ي spelling varies) followed by
  // the buy and sell cells inside the same <tr>.
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const row of rows) {
    if (!/دولار\s+أمريك[ىي]/.test(row)) continue;
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => cellText(m[1]));
    const numbers = cells.map((c) => Number(c)).filter((n) => Number.isFinite(n) && n > 0);
    if (numbers.length < 2) return null;
    const sell = numbers[1];
    return { rate: Math.round(sell * 10000) / 10000, rateDate };
  }
  return null;
}

export const CBE_RATES_URL =
  "https://www.cbe.org.eg/ar/economic-research/statistics/cbe-exchange-rates";
