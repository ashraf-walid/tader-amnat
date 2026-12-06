// src/lib/openingBalance.js
//
// Pure helpers for the consolidated-balance opening balance (الرصيد
// الافتتاحي — Ashraf's design, 2026-12-06). The "الرصيد المجمع" only
// knows the movements that flowed through this app (confirmed deposits
// and deducted Navis invoices), while the client's real position in
// the company's books also includes everything that happened before
// and outside the app. The opening balance is the anchor that ties
// the two together:
//
//   final = opening + confirmed deposits − deducted invoices
//
// Sign convention (the consolidated page's): POSITIVE means the client
// has money with the company; NEGATIVE means the client owes.
// No imports, so the rules stay unit-testable.

/** Rounds a money value to 2 decimals. */
export function roundMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

/**
 * Converts a trial-balance closing balance ({ debit, credit }) to a
 * signed number using the SAME convention as the client's own
 * كشف الحساب page (ClientBalance): debit − credit, where a positive
 * result is the client's funds with the company («ليك»). Ashraf
 * confirmed this reading on 2026-12-06: Zain's closing debit of
 * 11.62 is +11.62 — his remaining balance — not −11.62.
 */
export function trialSignedBalance(closingBalance) {
  const debit = Number(closingBalance?.debit) || 0;
  const credit = Number(closingBalance?.credit) || 0;
  return roundMoney(debit - credit);
}

/**
 * The suggested opening balance: the value that makes the consolidated
 * statement agree with the trial balance RIGHT NOW, given the app
 * movements already recorded for the account:
 *
 *   suggested = trialSigned − (confirmedDeposits − deductedInvoices)
 */
export function suggestOpeningBalance({ trialSigned, depositsTotal, deductionsTotal }) {
  const net = (Number(depositsTotal) || 0) - (Number(deductionsTotal) || 0);
  return roundMoney((Number(trialSigned) || 0) - net);
}
