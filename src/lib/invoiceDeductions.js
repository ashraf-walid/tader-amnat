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
      .replace(/（[^）]*）/g, " "),
  );
}

/**
 * Matches a Navis payee name to exactly one company account
 * ({ accountCode, account }) by normalized-name equality.
 *   • exactly one account with that normalized name → matched
 *   • none → unmatched (the uploader picks the account by hand)
 *   • more than one → ambiguous (never guessed; also picked by hand)
 */
export function matchPayeeToAccount(payeeName, accounts) {
  const target = normalizePayeeName(payeeName);
  if (!target) return { status: "unmatched", account: null, candidates: [] };
  const candidates = (accounts || []).filter(
    (a) => normalizePayeeName(a?.account) === target,
  );
  if (candidates.length === 1) {
    return { status: "matched", account: candidates[0], candidates };
  }
  if (candidates.length > 1) {
    return { status: "ambiguous", account: null, candidates };
  }
  return { status: "unmatched", account: null, candidates: [] };
}
