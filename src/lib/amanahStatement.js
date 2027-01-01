import Settings from "@/models/Settings";
import AccountData from "@/models/AccountData";
import AmanahStatement from "@/models/AmanahStatement";
import { normalizeAccountName } from "@/lib/excludedAccounts";
import { currentAmanahBatchId } from "@/lib/amanahCounter";

// Server-only helpers for the amanat statement (كشف الأمانات):
// بيان بالمبالغ التقديرية المستحقة عن العملاء جاري أمانات.
// Columns (Ashraf, 2026-12-30): م | اسم الحساب | اسم الشركة |
// المبالغ التقديرية | مبلغ الإيداع | ملاحظات (blank, handwritten
// after printing). No totals row. Print order is amanah 1 to the
// last — the reverse of the accounts screen.

export const COMPANY_LINKS_KEY = "companyNameLinks";

// The same account is written differently in the Excel invoices
// file and in the app (Ashraf's import, 2026-12-30): the Excel side
// ends with «(حساب تحت التسويه)» where the app ends with «جنيه»,
// names arrive truncated, and ى/ي, ة/ه, hamzas and spacing around
// «و» differ. Comparison therefore ignores those suffix words,
// punctuation and all spacing, so only a real name difference is
// reported.
const IGNORED_NAME_WORDS = new Set([
  "جنيه", "جني", "بالجنيه", "بالجنية", "حساب", "تحت", "التسويه",
  "التسوية", "السويه", "شركه", "شركة",
]);

export function normalizeStatementName(name) {
  return normalizeAccountName(name || "")
    .replace(/[()\[\]{}\-–—_/\\.,،:;'"«»]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !IGNORED_NAME_WORDS.has(word))
    .join("")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

/**
 * Company-name links imported from Excel (Payee Name = اسم الحساب,
 * contract customer name = اسم الشركة), keyed by normalized
 * account name so spelling differences (hamzas, ة/ه, spacing) still
 * match. Stored once in Settings and reused by later statements
 * until a newer import replaces them.
 */
export async function getCompanyLinks() {
  const doc = await Settings.findOne({ key: COMPANY_LINKS_KEY }).lean();
  return doc?.value && typeof doc.value === "object" ? doc.value : {};
}

export async function saveCompanyLinks(rows) {
  const links = await getCompanyLinks();
  let saved = 0;
  for (const row of rows || []) {
    const accountName = String(row?.payeeName || "").trim();
    const companyName = String(row?.contractCustomerName || "").trim();
    if (!accountName || !companyName) continue;
    links[normalizeStatementName(accountName)] = { accountName, companyName };
    saved += 1;
  }
  await Settings.findOneAndUpdate(
    { key: COMPANY_LINKS_KEY },
    { value: links },
    { upsert: true },
  );
  return saved;
}

/**
 * Statement rows from accounts' transactions: one row per numbered
 * deduction, ascending. المبالغ التقديرية is the deduction amount;
 * مبلغ الإيداع is the account's manual additions total, shown on
 * its first row only when the account was deducted more than once.
 */
/**
 * Company name for an account name from the imported links. Exact
 * normalized match first; then containment either way, because the
 * Excel Payee Name can arrive truncated (e.g. «اليامن لأعمال النقل
 * (تحت التسوية» without its closing part) while the app carries
 * the full account name.
 */
export function companyNameFor(accountName, companyLinks) {
  const normalized = normalizeStatementName(accountName || "");
  if (!normalized) return "";
  if (companyLinks[normalized]) return companyLinks[normalized].companyName;
  for (const [key, link] of Object.entries(companyLinks)) {
    if (key && (normalized.startsWith(key) || key.startsWith(normalized))) {
      return link.companyName;
    }
  }
  return "";
}

/** Whether two account names refer to the same account. */
export function accountNamesMatch(a, b) {
  const na = normalizeStatementName(a || "");
  const nb = normalizeStatementName(b || "");
  return Boolean(na && nb && (na === nb || na.startsWith(nb) || nb.startsWith(na)));
}

export function buildStatementRows(accounts, companyLinks, batchId, batchStartedAt) {
  const rows = [];
  for (const account of accounts || []) {
    const transactions = account.transactions || [];
    // Deposits are never summed (Ashraf, 2026-12-30): each deposit
    // shows exactly as recorded, paired in order with the amanat —
    // first deduction with first deposit on one row, second
    // deduction with the next deposit, and so on.
    const deposits = transactions
      .filter(
        (t) =>
          t.type === "addition" &&
          // Only this batch's deposits pair with its amanat;
          // additions carry no batch stamp, so the batch start
          // time is the boundary (the initial batch has none).
          (!batchStartedAt ||
            (new Date(t.date).getTime() || 0) >=
              new Date(batchStartedAt).getTime()),
      )
      .sort(
        (a, b) =>
          (new Date(a.date).getTime() || 0) - (new Date(b.date).getTime() || 0),
      );
    const numbered = transactions
      .filter(
        (t) =>
          t.type === "deduction" &&
          // Only the current file's batch belongs on its
          // statement: accounts absent from the new file keep
          // their old transactions, and their amanat must not
          // mix into the new day's statement (found in the
          // 2027-01-01 database export: 13 leftover amanat).
          (!batchId || t.amanahBatch === batchId) &&
          typeof t.amanahNumber === "number" &&
          t.amanahNumber > 0,
      )
      .sort((a, b) => a.amanahNumber - b.amanahNumber);
    numbered.forEach((t, index) => {
      rows.push({
        amanahNumber: t.amanahNumber,
        accountCode: account.accountCode || "",
        accountName: account.account || "",
        companyName: companyNameFor(account.account, companyLinks),
        estimatedAmount: Number(t.amount) || 0,
        depositAmount: deposits[index] ? Number(deposits[index].amount) || 0 : 0,
      });
    });
  }
  rows.sort((a, b) => a.amanahNumber - b.amanahNumber);
  return rows;
}

/**
 * The date the current statement belongs to: the accounts-file
 * upload date (batch start). For the initial batch (file uploaded
 * before this feature), the earliest amanah day, else today.
 */
export async function currentStatementDate(accounts) {
  const batchDoc = await Settings.findOne({ key: "amanahBatch" }).lean();
  if (batchDoc?.value?.startedAt) return new Date(batchDoc.value.startedAt);
  const days = (accounts || [])
    .flatMap((a) => a.transactions || [])
    .map((t) => t.amanahDate)
    .filter(Boolean)
    .sort();
  return days.length ? new Date(`${days[0]}T12:00:00`) : new Date();
}

/**
 * Snapshot the current statement into the archive before a new
 * file upload clears its transactions. One archive per batch;
 * re-archiving the same batch refreshes it. No numbered deductions
 * means nothing to archive.
 */
export async function archiveCurrentStatement() {
  const accounts = await AccountData.find({}).lean();
  const companyLinks = await getCompanyLinks();
  const batchId = await currentAmanahBatchId();
  const batchDoc = await Settings.findOne({ key: "amanahBatch" }).lean();
  const rows = buildStatementRows(
    accounts,
    companyLinks,
    batchId,
    batchDoc?.value?.startedAt,
  );
  if (rows.length === 0) return null;
  const statement = await AmanahStatement.findOneAndUpdate(
    { batchId },
    {
      batchId,
      statementDate: await currentStatementDate(accounts),
      dateRange: batchDoc?.value?.dateRange || "",
      rows,
    },
    { upsert: true, returnDocument: "after" },
  ).lean();
  return statement;
}
