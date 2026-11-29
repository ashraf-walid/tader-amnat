import { normalizeArabicText } from "./search-utils";

/**
 * Shared helpers for the owner-managed "excluded accounts" list.
 * Excluded accounts are parsed and shown locally like any other account,
 * but they are never uploaded to MongoDB (enforced in POST /api/data).
 *
 * Storage: a single Settings document with key "excludedAccounts",
 * whose value is an array of { code, name, addedBy, addedAt }.
 */

export const EXCLUDED_ACCOUNTS_KEY = "excludedAccounts";

/** Normalize an account code for comparison: trim, unify Arabic digits, drop spaces. */
export function normalizeAccountCode(code) {
  if (code === null || code === undefined) return "";
  return String(code)
    .trim()
    .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/\s+/g, "");
}

/** Normalize an account name for comparison using the project's Arabic normalizer. */
export function normalizeAccountName(name) {
  return normalizeArabicText(name || "").trim().replace(/\s+/g, " ");
}

/**
 * Codes match when they are exactly equal, or — mirroring the tolerance
 * already used to link clients to their accounts in
 * /api/client/balance (regex ^code\d{1,2}$) — when one numeric code is
 * the other plus 1–2 extra trailing digits. Codes extracted from the
 * HTML trial-balance file sometimes arrive with those extra digits, so
 * a single exclusion must cover the code and its longer variants.
 */
export function accountCodesMatch(codeA, codeB) {
  const a = normalizeAccountCode(codeA);
  const b = normalizeAccountCode(codeB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) return false;
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  const extra = longer.length - shorter.length;
  return extra >= 1 && extra <= 2 && longer.startsWith(shorter);
}

/**
 * An account is excluded when any entry covers it — see
 * exclusionEntryMatches for the exact rules.
 */
export function isAccountExcluded(account, excludedList) {
  if (!account || !Array.isArray(excludedList) || excludedList.length === 0) {
    return false;
  }
  return excludedList.some((entry) => exclusionEntryMatches(entry, account));
}

/**
 * Whether one exclusion entry covers a target account/entry.
 * - Exact code match: always covers, regardless of name.
 * - Tolerant code match (1–2 extra trailing digits): covers ONLY when
 *   the names also match — otherwise a short code would swallow every
 *   other client whose code merely starts with it (e.g. a stored
 *   1714217 must not exclude 17142178–17142181, four different offices).
 * - Entry without a code: covers by normalized name.
 * Target may be an account ({ accountCode, account }) or an entry
 * ({ code, name }).
 */
export function exclusionEntryMatches(entry, target) {
  const entryCode = normalizeAccountCode(entry?.code);
  const targetCode = normalizeAccountCode(target?.code ?? target?.accountCode);
  const entryName = normalizeAccountName(entry?.name);
  const targetName = normalizeAccountName(target?.name ?? target?.account);

  if (entryCode && targetCode) {
    if (entryCode === targetCode) return true;
    if (accountCodesMatch(entryCode, targetCode)) {
      return entryName !== "" && targetName !== "" && entryName === targetName;
    }
    return false;
  }
  if (!entryCode && entryName) {
    return targetName !== "" && entryName === targetName;
  }
  return false;
}

/** Split a list of accounts into { included, excluded } using the exclusion list. */
export function partitionAccounts(accounts, excludedList) {
  const included = [];
  const excluded = [];
  for (const account of accounts || []) {
    if (isAccountExcluded(account, excludedList)) excluded.push(account);
    else included.push(account);
  }
  return { included, excluded };
}

/** Validate and clean a raw exclusion entry coming from the client. */
export function sanitizeExcludedEntry(raw, actorName = "") {
  const code = normalizeAccountCode(raw?.code);
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  if (!code && !name) return null;
  return {
    code,
    name,
    addedBy: actorName || "",
    addedAt: new Date().toISOString(),
  };
}

/** Clean a stored list: drop invalid entries and duplicates (same
 *  coverage rules as exclusionEntryMatches, so two entries whose codes
 *  are digit-variants of each other are duplicates only when their
 *  names also match). */
export function sanitizeExcludedList(list) {
  if (!Array.isArray(list)) return [];
  const clean = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const code = normalizeAccountCode(entry.code);
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!code && !name) continue;
    const candidate = { code, name };
    const isDuplicate = clean.some(
      (kept) =>
        exclusionEntryMatches(kept, candidate) ||
        exclusionEntryMatches(candidate, kept)
    );
    if (isDuplicate) continue;
    clean.push({
      code,
      name,
      addedBy: typeof entry.addedBy === "string" ? entry.addedBy : "",
      addedAt: typeof entry.addedAt === "string" ? entry.addedAt : "",
    });
  }
  return clean;
}
