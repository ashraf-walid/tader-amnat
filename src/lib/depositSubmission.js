// src/lib/depositSubmission.js
//
// Pure helpers for the bank-deposit submission step (step 1 of the
// deposit-proof feature). No database or framework imports here so the
// rules stay unit-testable and shared between the API route and any
// future client-side pre-checks.

// Deposit images are a temporary verification aid for accounting: they
// are kept for at most one week, then deleted automatically (TTL index
// on DepositImage). The request record and the image hash stay forever.
export const IMAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Screenshots from InstaPay / mobile banking apps. 5 MB is generous for
// a compressed screenshot and keeps the shared database small.
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Validate one deposit submission.
 * The client enters ONLY the amount and the deposit image — no
 * transaction/reference number (it is sometimes very long); everything
 * else on the receipt is read from the image at review time.
 *
 * @param {{ amount: unknown, imageType?: string, imageSize?: number, declarationAccepted?: boolean }} input
 * @returns {{ ok: true, amount: number } | { ok: false, error: string }}
 */
export function validateDepositInput({ amount, imageType, imageSize, declarationAccepted } = {}) {
  const value = typeof amount === "string" ? Number(amount.trim()) : Number(amount);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, error: "يرجى إدخال مبلغ إيداع صحيح أكبر من صفر" };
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
  return { ok: true, amount: value };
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
