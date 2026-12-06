// src/lib/invoiceDeductions.js
//
// Pure helpers for the Navis invoice-deduction flow (decided by Ashraf
// 2026-12-06): accounting's deductions in the client's "الرصيد المجمع"
// come from the Navis billing invoice export (an .xls/.xlsx sheet whose
// header row is: Final Nbr | Payee | Payee Name | Contract Customer
// Name | Owed | Finalized Date).
//
//   • Payee Name            → the office (company account) the amount
//                             is deducted FROM.
//   • Contract Customer Name → the importer name shown on the row.
//   • Owed                   → the deduction amount.
//   • Final Nbr              → the invoice number — the dedupe key: an
//                             invoice can never be deducted twice.
//   • Finalized Date         → the deduction date.
//
// No database or framework imports, so the rules stay unit-testable.
// The browser converts the sheet to row arrays (SheetJS); everything
// from here on is validated again on the server.

import { normalizeNameForMatch } from "./codeMatch.js";

/**
 * A flat fee added to EVERY deducted invoice (Ashraf's rule,
 * 2026-12-06): the Navis "Owed" is the invoice amount, and the amount
 * actually deducted from the client's balance is always Owed + 5 EGP
 * (e.g. 6,402.99 in the file is deducted as 6,407.99). The fee is
 * computed on the server at apply time — never taken from the client.
 */
export const INVOICE_DEDUCTION_FEE = 5;

/** Total deducted for one invoice: Owed + the flat fee, at 2dp. */
export function deductionTotal(owed) {
  const n = Number(owed);
  if (!Number.isFinite(n)) return null;
  return Math.round((n + INVOICE_DEDUCTION_FEE) * 100) / 100;
}

const HEADER_ALIASES = {
  invoiceNumber: ["final nbr", "final number", "invoice nbr", "invoice number"],
  payee: ["payee"],
  payeeName: ["payee name"],
  importer: ["contract customer name", "contract customer", "customer name"],
  amount: ["owed", "amount", "total owed"],
  date: ["finalized date", "finalised date", "invoice date", "date"],
};

function normalizeHeader(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Finds the header row in a sheet given as row arrays and maps each
 * known column to its index. Returns null when the sheet does not look
 * like a Navis invoice export (the invoice-number column is the anchor:
 * without it there is nothing safe to deduct).
 */
export function findInvoiceColumns(sheetRows) {
  if (!Array.isArray(sheetRows)) return null;
  for (let r = 0; r < sheetRows.length; r++) {
    const row = sheetRows[r];
    if (!Array.isArray(row)) continue;
    const headers = row.map(normalizeHeader);
    const columns = {};
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      const idx = headers.findIndex((h) => aliases.includes(h));
      if (idx !== -1) columns[field] = idx;
    }
    if (columns.invoiceNumber !== undefined && columns.amount !== undefined) {
      return { headerRowIndex: r, columns };
    }
  }
  return null;
}

/** Parses an "Owed" cell: "39,033.59 " → 39033.59. Null when not a number. */
export function parseInvoiceAmount(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined) return null;
  const cleaned = String(value).replace(/[,\s]/g, "").replace(/[^\d.\-]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses a "Finalized Date" cell into a Date (UTC midnight). Accepts a
 * Date, an Excel serial number, "YYYY-MM-DD" and "DD/MM/YYYY" strings.
 * Returns null when the value cannot be read as a date.
 */
export function parseInvoiceDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Excel serial → JS date (epoch 1899-12-30).
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const s = value.trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Extracts invoice rows from a sheet (row arrays). Rows above the
 * header (the Navis export prints a "Displaying N item(s)" line) and
 * blank rows are skipped. A data row with an unreadable amount or a
 * missing invoice number is reported in `invalid` instead of being
 * silently dropped — nothing in this flow disappears quietly.
 */
export function extractNavisInvoiceRows(sheetRows) {
  const found = findInvoiceColumns(sheetRows);
  if (!found) return { rows: [], invalid: [], headerFound: false };
  const { headerRowIndex, columns } = found;
  const cell = (row, field) =>
    columns[field] === undefined ? undefined : row[columns[field]];

  const rows = [];
  const invalid = [];
  for (let r = headerRowIndex + 1; r < sheetRows.length; r++) {
    const row = sheetRows[r];
    if (!Array.isArray(row)) continue;
    const invoiceNumber = String(cell(row, "invoiceNumber") ?? "").trim();
    const payeeName = String(cell(row, "payeeName") ?? "").trim();
    const rawAmount = cell(row, "amount");
    const isBlank =
      !invoiceNumber &&
      !payeeName &&
      (rawAmount === undefined || rawAmount === null || rawAmount === "");
    if (isBlank) continue;

    const amount = parseInvoiceAmount(rawAmount);
    const date = parseInvoiceDate(cell(row, "date"));
    if (!invoiceNumber || amount === null || amount <= 0) {
      invalid.push({
        rowIndex: r,
        invoiceNumber,
        payeeName,
        reason: !invoiceNumber
          ? "رقم الفاتورة مفقود"
          : "المبلغ غير مقروء أو غير موجب",
      });
      continue;
    }
    rows.push({
      invoiceNumber,
      payee: String(cell(row, "payee") ?? "").trim(),
      payeeName,
      importer: String(cell(row, "importer") ?? "").trim(),
      amount,
      date: date ? date.toISOString() : null,
    });
  }
  return { rows, invalid, headerFound: true };
}

/**
 * Name normalization for payee matching: the shared Arabic
 * normalization (ة/ه، ى/ي، الهمزات، التطويل) PLUS stripping any
 * parenthesised suffix — Navis writes the payee as e.g.
 * "زين ترانس لأعمال النقل(حساب تحت التسوية)" while the company's
 * official account name carries no such suffix. Applied to BOTH sides
 * so the comparison is symmetric.
 */
export function normalizePayeeName(name) {
  return normalizeNameForMatch(
    String(name ?? "")
      .replace(/\([^)]*\)/g, " ")
      .replace(/（[^）]*）/g, " ")
      .replace(/ئ/g, "ي"),
  );
}

/**
 * Tokens that vary between the Navis payee name and the trial-balance
 * account name WITHOUT identifying a different account — currency
 * words (Ashraf, 2026-12-06: the same office appears with جنيه in one
 * place and دولار or nothing in another) and legal-form words. They
 * are dropped from BOTH sides before comparing. The set holds the
 * NORMALIZED forms (ة→ه, ؤ→و). Distinctive words are never dropped:
 * e.g. «مصري» stays, because «مكتب المصري» is a real office name.
 */
const NOISE_TOKENS = new Set([
  "جنيه",
  "دولار",
  "يورو",
  "ريال",
  "درهم",
  "دينار",
  "فرنك",
  "شركه",
  "موسسه",
  "egp",
  "usd",
  "eur",
  "sar",
  "aed",
  "kwd",
]);

/** The identifying tokens of a name: normalized, noise tokens removed. */
export function corePayeeTokens(name) {
  const norm = normalizePayeeName(name);
  if (!norm) return [];
  return norm.split(" ").filter((tok) => tok && !NOISE_TOKENS.has(tok));
}

export function corePayeeName(name) {
  return corePayeeTokens(name).join(" ");
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Similarity between two core names, 0..1: token overlap (Dice) blended
 * with character-level similarity of the joined names, so both word
 * differences («جنيه» style suffixes, extra words) and small spelling
 * differences are reflected.
 */
function nameSimilarity(targetTokens, targetJoined, otherTokens, otherJoined) {
  const setA = new Set(targetTokens);
  const setB = new Set(otherTokens);
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const tok of setA) if (setB.has(tok)) inter++;
  const dice = (2 * inter) / (setA.size + setB.size);
  const maxLen = Math.max(targetJoined.length, otherJoined.length);
  const levRatio = maxLen ? 1 - levenshtein(targetJoined, otherJoined) / maxLen : 0;
  return 0.65 * dice + 0.35 * levRatio;
}

/** A near match is suggested only when it is clearly the best one. */
export const SUGGEST_THRESHOLD = 0.7;
export const SUGGEST_MARGIN = 0.08;

/**
 * Matches a Navis payee name to a company account
 * ({ accountCode, account }):
 *   • "matched"   — exactly one account whose core name (noise tokens
 *                   removed) equals the payee's core name. Note two
 *                   accounts that differ ONLY by a currency word
 *                   (…جنيه vs …دولار) share a core name, so a payee
 *                   without the currency word is "ambiguous" between
 *                   them — never guessed.
 *   • "suggested" — no exact core match, but one account is clearly
 *                   the closest (score ≥ threshold AND ahead of the
 *                   runner-up by the margin). The preview pre-selects
 *                   it, clearly flagged, and the owner still confirms.
 *   • "ambiguous" — several accounts are similarly close; the owner
 *                   picks by hand.
 *   • "unmatched" — nothing close; the owner picks by hand.
 */
export function matchPayeeToAccount(payeeName, accounts) {
  const pool = accounts || [];
  const targetCore = corePayeeName(payeeName);
  if (!targetCore) return { status: "unmatched", account: null, candidates: [], score: 0 };

  const exact = pool.filter((a) => corePayeeName(a?.account) === targetCore);
  if (exact.length === 1) {
    return { status: "matched", account: exact[0], candidates: exact, score: 1 };
  }
  if (exact.length > 1) {
    return { status: "ambiguous", account: null, candidates: exact, score: 1 };
  }

  const targetTokens = targetCore.split(" ");
  const scored = pool
    .map((a) => ({
      account: a,
      score: nameSimilarity(
        targetTokens,
        targetCore,
        corePayeeTokens(a?.account),
        corePayeeName(a?.account),
      ),
    }))
    .filter((s) => s.score > 0)
    .sort((x, y) => y.score - x.score);

  const best = scored[0];
  if (!best || best.score < SUGGEST_THRESHOLD) {
    return { status: "unmatched", account: null, candidates: [], score: best?.score || 0 };
  }
  const second = scored[1];
  if (second && best.score - second.score < SUGGEST_MARGIN) {
    return {
      status: "ambiguous",
      account: null,
      candidates: scored
        .filter((s) => best.score - s.score < SUGGEST_MARGIN)
        .map((s) => s.account),
      score: best.score,
    };
  }
  return { status: "suggested", account: best.account, candidates: [best.account], score: best.score };
}
