// src/lib/depositReview.js
//
// Pure helpers for the accounting review of deposit submissions.
// No database or framework imports here so the rules stay unit-testable.

/**
 * Validate an accounting review decision.
 * Rejection requires a reason (the client sees it); approval does not.
 *
 * @param {{ action: unknown, note?: unknown }} input
 * @returns {{ ok: true, action: "approve" | "reject", note: string } | { ok: false, error: string }}
 */
export function validateReviewInput({ action, note } = {}) {
  const normalized = typeof action === "string" ? action.trim().toLowerCase() : "";
  if (normalized !== "approve" && normalized !== "reject") {
    return { ok: false, error: "قرار المراجعة غير صحيح — اختر الموافقة أو الرفض" };
  }
  const noteText = typeof note === "string" ? note.trim() : "";
  if (normalized === "reject" && !noteText) {
    return { ok: false, error: "يرجى كتابة سبب الرفض — سيظهر للعميل مع القرار" };
  }
  return { ok: true, action: normalized, note: noteText };
}
