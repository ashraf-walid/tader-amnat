// src/lib/impersonation.js
//
// Pure rules for owner impersonation ("معاينة كالمستخدم"): the owner
// views the app exactly as another user sees it — same session claims,
// same routes, same data — to verify every role works. The
// impersonation session is a real session for the target user plus an
// `impersonatedBy` marker; the owner's own session is parked in a
// separate cookie and restored on exit. No imports, so the rules stay
// unit-testable.

// Cookie that parks the owner's original session while impersonating.
export const OWNER_SESSION_COOKIE = "owner-session";

// An impersonation session is for a focused check, not a workday.
export const IMPERSONATION_TTL_SECONDS = 4 * 60 * 60;

// Where each role lands right after impersonation starts: a client
// goes straight to his balance — the page the owner most often wants
// to verify — accounts management to the deposit review page, and
// everyone else to the app home.
export function impersonationLandingPath(role) {
  const r = String(role || "").toLowerCase();
  if (r === "client") return "/client/balance";
  if (r === "accounts_manager") return "/admin/deposits";
  return "/";
}

/** True when the decoded session token is an impersonation session. */
export function isImpersonationSession(decoded) {
  return Boolean(decoded && decoded.impersonatedBy);
}

/**
 * Whether `actor` (the decoded session of the caller) may start
 * impersonating `target` (a user record). Owner only, never another
 * owner, never himself, never an inactive account, and never from
 * inside an impersonation session (no nesting).
 *
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function canImpersonate(actor, target) {
  if (!actor || String(actor.role || "").toLowerCase() !== "owner") {
    return { ok: false, error: "المعاينة متاحة للمالك فقط" };
  }
  if (isImpersonationSession(actor)) {
    return { ok: false, error: "أنت في وضع المعاينة بالفعل — أنهِ المعاينة الحالية أولاً" };
  }
  if (!target) {
    return { ok: false, error: "المستخدم غير موجود" };
  }
  const actorId = String(actor.userId || actor.id || "");
  const targetId = String(target._id || target.id || "");
  if (targetId && actorId && targetId === actorId) {
    return { ok: false, error: "لا يمكنك معاينة حسابك الخاص" };
  }
  if (String(target.role || "").toLowerCase() === "owner") {
    return { ok: false, error: "لا يمكن معاينة حساب مالك آخر" };
  }
  if (target.isActive === false) {
    return { ok: false, error: "هذا الحساب غير مفعّل — فعّله أولاً قبل معاينته" };
  }
  return { ok: true };
}

/**
 * Whether the parked owner session (decoded) may be restored: it must
 * be a genuine owner session, not itself an impersonation session.
 */
export function canRestoreOwnerSession(ownerDecoded) {
  return Boolean(
    ownerDecoded &&
      String(ownerDecoded.role || "").toLowerCase() === "owner" &&
      !isImpersonationSession(ownerDecoded),
  );
}
