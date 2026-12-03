// ─── Credential normalization ────────────────────────────────────────────────
// Accounts created by copy-pasting a username or password (e.g. from
// WhatsApp) can silently carry invisible characters — zero-width joiners,
// BOMs, tatweel — and passwords typed on an Arabic keyboard carry
// Arabic-Indic digits (١٢٣) where a Latin keyboard types 123. The stored
// string and the typed string then differ while looking identical, and
// login fails forever with "wrong credentials".
//
// These helpers make creation, editing and login agree on one form:
//  - usernames are stored stripped of invisible characters;
//  - login additionally tries normalized password variants, so a
//    keyboard difference never locks a user out — while the raw
//    password is always tried first, so existing accounts never break.

// Zero-width space/joiners, direction marks, bidi controls, word joiner, BOM
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const TATWEEL_RE = /\u0640/g; // Arabic kashida — decorative, often pasted with names

/** Removes zero-width / bidi / BOM characters that copy-paste smuggles in. */
export function stripInvisible(value) {
  return String(value ?? "").replace(INVISIBLE_RE, "");
}

/** Arabic-Indic (U+0660-0669) and Persian (U+06F0-06F9) digits → Latin 0-9. */
export function arabicDigitsToLatin(value) {
  return String(value ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** Latin digits → Arabic-Indic, for the reverse login fallback. */
export function latinDigitsToArabic(value) {
  return String(value ?? "").replace(
    /[0-9]/g,
    (d) => String.fromCharCode(0x0660 + Number(d)),
  );
}

/** The one canonical username form: stripped, Arabic letter forms
 * unified (the same rules the app already uses for account-name
 * matching in search-utils), trimmed, lowercased. Egyptian typing
 * freely swaps ى/ي, ة/ه and hamzated alefs — فتحي and فتحى are the
 * same person at the keyboard, so they are the same username here. */
export function normalizeUsername(value) {
  return stripInvisible(String(value ?? ""))
    .replace(/\u0640/g, "") // tatweel
    .replace(/[\u064B-\u0653\u0670]/g, "") // tashkeel (diacritics)
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .trim()
    .toLowerCase();
}

/**
 * The canonical stored form of a NEW password: invisible characters
 * removed and Arabic digits unified to Latin. Passwords are hashed in
 * this form at creation/edit time, so from then on the user can type
 * the password on any keyboard and the cleaned login variant matches.
 * (Accounts whose password was stored uncleaned in the past are healed
 * the next time an admin re-sets their password.)
 */
export function cleanPasswordForStorage(password) {
  return arabicDigitsToLatin(stripInvisible(password));
}

/**
 * Password forms worth trying at login, in order: the raw password
 * first (existing accounts always match here), then the cleaned form
 * (invisible characters removed, Arabic digits unified to Latin),
 * then the Arabic-Indic digit form (for accounts whose password was
 * set from an Arabic keyboard but is now typed on a Latin one).
 * Duplicates are removed.
 */
export function passwordVariants(password) {
  const raw = String(password ?? "");
  const cleaned = arabicDigitsToLatin(stripInvisible(raw));
  const arabicForm = latinDigitsToArabic(stripInvisible(raw));
  return [...new Set([raw, cleaned, arabicForm])].filter((v) => v !== "");
}
