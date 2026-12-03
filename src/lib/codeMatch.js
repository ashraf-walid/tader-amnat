// src/lib/codeMatch.js
//
// Pure helpers for the "shorter code" direction of client-balance
// matching: the registered code is 1–2 trailing digits LONGER than the
// code in the currently uploaded trial-balance file (the reverse of
// the long-standing longer-file direction). This direction is
// dangerous to guess — a stripped prefix can collide with another
// office's code — so a match is accepted only when it is provably the
// same account:
//   • if the user has a stored official linked name, the candidate's
//     company name must equal it after Arabic normalization; or
//   • otherwise, there must be exactly ONE shorter candidate.
// No database or framework imports, so the rules stay unit-testable.

// No imports at all, so the rules stay unit-testable anywhere.

/**
 * Same Arabic normalization the exclusion matching uses for account
 * names (mirrors normalizeArabicText in search-utils, plus trim and
 * whitespace collapsing as in excludedAccounts.normalizeAccountName).
 */
export function normalizeNameForMatch(name) {
  if (!name) return "";
  return String(name)
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/[ى]/g, "ي")
    .replace(/[ة]/g, "ه")
    .replace(/[ؤ]/g, "و")
    .replace(/ـ/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

/** The codes obtained by stripping 1, then 2, trailing digits. */
export function shorterCodeCandidates(codeStr) {
  const code = String(codeStr ?? "").trim();
  if (!/^\d+$/.test(code)) return [];
  return [code.slice(0, -1), code.slice(0, -2)].filter((s) => s.length > 0);
}

/**
 * Picks the company account for a registered code in the shorter
 * direction, or null when no candidate is provably the same account.
 * Candidates are account-like objects ({ accountCode, account });
 * the closest code (fewest stripped digits) wins.
 */
export function pickShorterCodeMatch(codeStr, candidates, storedOfficialName) {
  const validCodes = shorterCodeCandidates(codeStr);
  if (!validCodes.length) return null;
  const pool = (candidates || []).filter((c) =>
    validCodes.includes(String(c?.accountCode ?? "").trim()),
  );
  if (!pool.length) return null;
  pool.sort(
    (a, b) => String(b.accountCode).length - String(a.accountCode).length,
  );

  const stored = normalizeNameForMatch(storedOfficialName || "");
  if (stored) {
    return pool.find((c) => normalizeNameForMatch(c.account) === stored) || null;
  }
  return pool.length === 1 ? pool[0] : null;
}
