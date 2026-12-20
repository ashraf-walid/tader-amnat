// src/lib/paperDeclaration.js
//
// The standing PAPER declaration ("الإقرار الورقي الشامل"): one signed
// and office-stamped paper per company account (office), uploaded by the
// client from his own account and approved by accounts management
// ("إدارة الحسابات") only. Once approved it is the master undertaking
// behind every electronic deposit that office submits — and the gate:
// no office may submit deposits before its paper declaration is
// approved (Ashraf's ruling, 2026-12-05).
//
// Pure helpers only (no DB/framework imports) so the wording and the
// gate rule stay unit-testable and shared between API and UI.

// The company's official legal name, printed by the system at the top
// of the declaration template. (To be filled with the exact registered
// name; while empty the template falls back to a write-in line.)
export const COMPANY_OFFICIAL_NAME = "شركة دمياط لتداول الحاويات والبضائع";

// TEMPORARY SUSPENSION (Ashraf, 2026-12-05): the paper-declaration
// feature is switched off for now — deposits work without it and its
// navigation entries are hidden. Flip this to true to restore the
// whole feature (deposit gate, pages, review) exactly as it was;
// no declaration data is ever touched by the switch.
export const PAPER_DECLARATION_ENABLED = false;

export const DECLARATION_STATUS = {
  NONE: "none",
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
};

/** The gate: deposits open only for an office with an approved paper. */
export function depositsAllowed(declaration) {
  return declaration?.status === DECLARATION_STATUS.APPROVED;
}

/**
 * The declaration paragraphs as printed on the template. The office's
 * name and account code are prefilled by the system; the signer writes
 * his name, capacity, national ID and phone by hand, then signs and
 * stamps. The company name line uses COMPANY_OFFICIAL_NAME when set.
 */
export function buildDeclarationParagraphs({ officeName = "", accountCode = "" } = {}) {
  const companyLine = COMPANY_OFFICIAL_NAME
    ? `المقدّمة إلى ${COMPANY_OFFICIAL_NAME}`
    : "المقدّمة إلى الشركة";
  return [
    `أقرّ أنا الموقّع أدناه، بصفتي صاحب / المفوّض بالتوقيع عن «${officeName}» (حساب شركة رقم ${accountCode})، بأن جميع طلبات الإيداع البنكي ${companyLine} عبر النظام الإلكتروني من خلال حسابات الدخول المرتبطة بحسابنا المذكور تُعدّ صادرة مني وملزمة لي إلزامًا كاملًا، كما لو كانت مقدّمة وموقّعة مني ورقيًا.`,
    "وأتحمّل كامل المسؤولية عن صحة هذه الطلبات، وعن المبالغ والبنوك وصور الإيصالات المرفقة بها، وعن أي استخدام يتم من خلال بيانات الدخول الخاصة بنا.",
    "وأوافق على أن تكون سجلات النظام الإلكترونية الخاصة بكل طلب (المبلغ، والبنك، وبصمة صورة الإيصال، وتوقيت التقديم) هي المرجع المتفق عليه لإثبات ما قُدّم من خلالنا.",
    "وأعلم وأوافق على أن اعتماد أي إيداع وإدراجه في حسابنا مشروط بتحقق الشركة من وصول المبلغ فعليًا ومطابقته لكشف الحساب البنكي، وأن مجرد تقديم الطلب إلكترونيًا لا يعني اعتماده.",
    "وأتعهّد بتسليم أصل هذا الإقرار إلى الشركة، وبأن أقدّم أصل أي مستند متعلق بهذه الطلبات متى طلبت الشركة ذلك.",
  ];
}
