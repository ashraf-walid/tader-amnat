import AccountData from "@/models/AccountData";

/**
 * Linking a platform user to a company account (from the uploaded
 * trial-balance data in AccountData) by code AND official name.
 *
 * Code matching tolerates the known 1–2 extra trailing digits in both
 * directions, because the code printed in a newly uploaded file can be
 * slightly longer or shorter than the registered one:
 *   exact   — the codes are identical
 *   longer  — the company code is the registered code + 1–2 digits
 *   shorter — the company code is the registered code − 1–2 digits
 * The admin sees the resolved official name when saving, which is the
 * human check that the tolerant match landed on the right account.
 */
export function findLinkedAccount(codeStr, accounts) {
  const code = String(codeStr ?? "").trim();
  if (!/^\d+$/.test(code)) return null;
  const list = (accounts || [])
    .map((a) => ({
      accountCode: String(a?.accountCode ?? "").trim(),
      account: typeof a?.account === "string" ? a.account : "",
    }))
    .filter((a) => a.accountCode);

  const exact = list.find((a) => a.accountCode === code);
  if (exact) return { ...exact, matchType: "exact" };

  const longer = list
    .filter(
      (a) =>
        a.accountCode.startsWith(code) &&
        a.accountCode.length - code.length >= 1 &&
        a.accountCode.length - code.length <= 2
    )
    .sort((x, y) => x.accountCode.length - y.accountCode.length);
  if (longer.length) return { ...longer[0], matchType: "longer" };

  const shorter = list
    .filter(
      (a) =>
        code.startsWith(a.accountCode) &&
        code.length - a.accountCode.length >= 1 &&
        code.length - a.accountCode.length <= 2
    )
    .sort((x, y) => y.accountCode.length - x.accountCode.length);
  if (shorter.length) return { ...shorter[0], matchType: "shorter" };

  return null;
}

/** Resolve a registered code against the current company accounts in the DB. */
export async function resolveCompanyAccount(rawCode) {
  const code = String(rawCode ?? "").trim();
  if (!/^\d+$/.test(code)) return null;
  const shorterCandidates = [code.slice(0, -1), code.slice(0, -2)].filter(
    (s) => s.length > 0
  );
  const or = [
    { accountCode: code },
    { accountCode: { $regex: `^${code}\\d{1,2}$` } },
  ];
  if (shorterCandidates.length) {
    or.push({ accountCode: { $in: shorterCandidates } });
  }
  const candidates = await AccountData.find({ $or: or })
    .select("account accountCode")
    .lean();
  return findLinkedAccount(code, candidates);
}
