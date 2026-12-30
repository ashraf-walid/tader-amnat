// Amanah number (رقم الأمانة): a sequential number stamped on every
// manual deduction (تخصيم مبلغ) at save time — 1, 2, 3, …
// The sequence belongs to the uploaded file's batch (Ashraf,
// 2026-12-30): a new trial-balance file is uploaded every official
// workday, worked from scratch, with its own new amanat statement —
// so each upload restarts the sequence from 1, and the statement is
// tied to that day's uploaded accounts. A number only identifies an
// amanah together with its batch (amanahBatch on the transaction);
// amanahDate (YYYY-MM-DD, Africa/Cairo) records the day it was
// stamped. Accounts start with no number; a
// deduction takes the next number in its day's sequence, and a later
// deduction on the same account takes the next one again. Numbers are
// assigned by the server only (see amanahCounter.js) so two devices
// can never hand out the same number on the same day.

/** The amanah day (YYYY-MM-DD) a moment belongs to, in Cairo time. */
export function amanahDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** All amanah numbers on an account's transactions, in order. */
export function amanahNumbersOf(transactions) {
  return (transactions || [])
    .map((t) => t?.amanahNumber)
    .filter((n) => typeof n === "number" && n > 0);
}

/**
 * Display rows for the accounts list (Ashraf, 2026-12-30): amanah
 * number takes priority in the ordering, largest number on top:
 * amanah 2 sits above amanah 1, and each new amanah lands at the
 * very top (Ashraf, 2026-12-30 evening). An account with amanah
 * numbers appears once per number — never two numbers in one row —
 * at that number's place in the sequence, with the same balance on
 * every appearance. Accounts without a number follow, in their
 * original order. Returns [{ item, amanahNumber }] with
 * amanahNumber null for unnumbered accounts. Display only: the
 * accounts themselves are not duplicated anywhere else, so totals
 * and counts still see each account once.
 */
export function expandAmanahRows(accounts) {
  const numbered = [];
  const unnumbered = [];
  for (const item of accounts || []) {
    const numbers = amanahNumbersOf(item.transactions);
    if (numbers.length === 0) {
      unnumbered.push({ item, amanahNumber: null });
    } else {
      for (const amanahNumber of numbers) {
        numbered.push({ item, amanahNumber });
      }
    }
  }
  numbered.sort((a, b) => b.amanahNumber - a.amanahNumber);
  return [...numbered, ...unnumbered];
}

const transactionKey = (t) => {
  const time = new Date(t?.date).getTime();
  return `${t?.type}|${Number(t?.amount) || 0}|${Number.isNaN(time) ? "" : time}`;
};

/**
 * Copy server-stamped fields (amanahNumber, createdBy) onto the local
 * copy of the same transactions after a background save confirms.
 * Local transactions the server has not seen yet (a second save still
 * in flight) are kept untouched. Returns the original array when
 * nothing changed, so callers can skip a re-render.
 */
export function mergeServerStamps(localTransactions, serverTransactions) {
  if (!Array.isArray(localTransactions) || !Array.isArray(serverTransactions)) {
    return localTransactions;
  }
  const unmatched = new Map();
  for (const t of serverTransactions) {
    const key = transactionKey(t);
    if (!unmatched.has(key)) unmatched.set(key, []);
    unmatched.get(key).push(t);
  }
  let changed = false;
  const merged = localTransactions.map((t) => {
    const match = unmatched.get(transactionKey(t))?.shift();
    if (!match) return t;
    const amanahNumber = t.amanahNumber ?? match.amanahNumber;
    const amanahDate = t.amanahDate ?? match.amanahDate;
    const amanahBatch = t.amanahBatch ?? match.amanahBatch;
    const createdBy = t.createdBy ?? match.createdBy;
    if (
      amanahNumber === t.amanahNumber &&
      amanahDate === t.amanahDate &&
      amanahBatch === t.amanahBatch &&
      createdBy === t.createdBy
    ) {
      return t;
    }
    changed = true;
    return { ...t, amanahNumber, amanahDate, amanahBatch, createdBy };
  });
  return changed ? merged : localTransactions;
}
