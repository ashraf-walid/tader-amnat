// src/lib/depositSubmission.js
//
// Pure helpers for the bank-deposit submission step (step 1 of the
// deposit-proof feature). No database or framework imports here so the
// rules stay unit-testable and shared between the API route and any
// future client-side pre-checks.

import { depositBankOptions } from "./bankAccounts.js";

// Deposit images are a temporary verification aid for accounting: they
// are kept for at most one week, then deleted automatically (TTL index
// on DepositImage). The request record and the image hash stay forever.
export const IMAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// The declaration the client accepts inside the submission. This text
// is the SINGLE source of truth: the client UI renders exactly this
// string, and the server stamps a snapshot of it (text + version +
// SHA-256 hash) into every DepositRequest at submission time — so what
// the client accepted is provable from the record itself, even if the
// wording is edited later. Any wording change MUST bump the version.
export const DECLARATION_VERSION = 1;
export const DECLARATION_TEXT =
  "أقرّ بأنني قمت بتحويل هذا المبلغ إلى حساب الشركة، وأن بيانات هذا الإيداع صحيحة، وأتحمّل مسؤولية أي خطأ في المبلغ أو الصورة المرفقة.";

// Screenshots from InstaPay / mobile banking apps. 5 MB is generous for
// a compressed screenshot and keeps the shared database small.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

// The banks the client can say he deposited into — the company's own
// bank accounts from the bank-accounts page (the single source of
// truth in src/lib/bankAccounts.js), one option per account, labelled
// with the account's last four digits so accounting can match the
// deposit against the exact account's statement. The admin can
// override this list at any time through the Settings key
// `depositBanks` (an array of names) without a code change; until
// then the company's real accounts apply.
export const DEFAULT_DEPOSIT_BANKS = depositBankOptions();

/**
 * Resolves the effective bank list from a stored Settings value.
 * Falls back to the defaults unless the value is a non-empty array of
 * non-empty strings.
 */
export function resolveDepositBanks(settingsValue) {
  if (Array.isArray(settingsValue)) {
    const cleaned = settingsValue
      .filter((b) => typeof b === "string")
      .map((b) => b.trim())
      .filter(Boolean);
    if (cleaned.length > 0) return cleaned;
  }
  return DEFAULT_DEPOSIT_BANKS;
}

/**
 * Validate one deposit submission.
 * The client enters ONLY the amount, the bank he deposited into, and
 * the deposit image — no transaction/reference number (it is sometimes
 * very long); everything else on the receipt is read from the image at
 * review time.
 *
 * @param {{ amount: unknown, bank?: unknown, banks?: string[], imageType?: string, imageSize?: number, declarationAccepted?: boolean }} input
 * @returns {{ ok: true, amount: number, bank: string } | { ok: false, error: string }}
 */
export function validateDepositInput({ amount, bank, banks, imageType, imageSize, declarationAccepted } = {}) {
  const value = typeof amount === "string" ? Number(amount.trim()) : Number(amount);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, error: "يرجى إدخال مبلغ إيداع صحيح أكبر من صفر" };
  }
  const bankName = typeof bank === "string" ? bank.trim() : "";
  if (!bankName) {
    return { ok: false, error: "يرجى اختيار البنك الذي أودعت فيه المبلغ" };
  }
  if (Array.isArray(banks) && banks.length > 0 && !banks.includes(bankName)) {
    return { ok: false, error: "البنك المختار غير متاح — اختر من قائمة بنوك الشركة" };
  }
  if (declarationAccepted !== true) {
    return { ok: false, error: "يرجى تأكيد إقرار الإيداع قبل الإرسال" };
  }
  if (!imageType || !imageSize) {
    return { ok: false, error: "يرجى إرفاق صورة الإيداع" };
  }
  if (!ALLOWED_IMAGE_TYPES.includes(imageType)) {
    return { ok: false, error: "صيغة الصورة غير مدعومة — استخدم صورة JPG أو PNG أو WebP" };
  }
  if (imageSize > MAX_IMAGE_BYTES) {
    return { ok: false, error: "حجم الصورة أكبر من الحد المسموح (5 ميجابايت)" };
  }
  return { ok: true, amount: value, bank: bankName };
}

/** Human-facing reference number issued to the client as his receipt. */
export function formatDepositReference(sequence) {
  const n = Number(sequence);
  if (!Number.isFinite(n) || n < 1) return "DEP-00000";
  return `DEP-${String(Math.floor(n)).padStart(5, "0")}`;
}

/** When the stored image for a submission made at `from` will expire. */
export function imageExpiresAt(from = new Date()) {
  return new Date(new Date(from).getTime() + IMAGE_TTL_MS);
}
