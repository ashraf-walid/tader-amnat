// src/lib/bankAccounts.js
//
// The company's bank accounts — the single source of truth, shown to
// clients on the bank-accounts page (where they get the account number
// to deposit into) and used as the bank choices in deposit submission,
// so a client always picks the exact account he deposited into and
// accounting can match it against that account's statement.

export const BANK_ACCOUNTS = [
  {
    id: 1,
    bank: "البنك الأهلي المصري",
    account: "4083070470074700013",
    currency: "جنيه مصري",
    accent: "#3b82f6",
  },
  {
    id: 2,
    bank: "بنك مصر",
    account: "2650199000000041",
    currency: "جنيه مصري",
    accent: "#10b981",
  },
  {
    id: 3,
    bank: "بنك قناة السويس — فرع ميناء دمياط",
    account: "3130001010100101",
    currency: "جنيه مصري",
    accent: "#f59e0b",
  },
  {
    id: 4,
    bank: "البنك القطري الوطني الأهلي",
    account: "2031572401836",
    currency: "جنيه مصري",
    accent: "#06b6d4",
  },
  {
    id: 5,
    bank: "البنك العربي الإفريقي الدولي",
    account: "1007219410020201",
    currency: "جنيه مصري",
    accent: "#8b5cf6",
  },
  {
    id: 6,
    bank: "بنك الإسكندرية",
    account: "331002993001",
    currency: "جنيه مصري",
    accent: "#ec4899",
  },
  {
    id: 7,
    bank: "البنك التجاري الدولي (CIB)",
    account: "100005383085",
    currency: "جنيه مصري",
    accent: "#14b8a6",
  },
  {
    id: 8,
    bank: "البنك الأهلي المصري",
    account: "4083070743303600012",
    currency: "جنيه مصري",
    accent: "#3b82f6",
  },
];

/**
 * The choices offered in the deposit form: one per company account,
 * labelled with the bank name and the account's last four digits —
 * the company holds two accounts at البنك الأهلي المصري, and the
 * digits are what tell them apart for statement matching.
 */
export function depositBankOptions() {
  return BANK_ACCOUNTS.map((a) => `${a.bank} ••••${String(a.account).slice(-4)}`);
}
