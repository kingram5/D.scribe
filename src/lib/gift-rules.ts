// Gift codes (Kyle 2026-12-12). Pure rules, safe to import in client components.
// Server-side money paths live in src/lib/gift-codes.ts; the table and the
// claim/clawback functions in supabase/migrations/034_gift_codes.sql.

import { PLAN_99 } from "@/lib/tiers";

/**
 * What a giver pays, in cents. One price, one gift. $49 since 2026-12-16
 * (Kyle tg 16965: "make the gift also be $49", the Founding price; it was $99).
 * While the Founding offer runs, the recipient's month also carries the
 * Founding price, so a card added by day 30 keeps it at $49 a month
 * (src/lib/gift-redeem.ts, giveGiftTrialFoundingPrice).
 */
export const GIFT_PRICE_CENTS = 4900;

/**
 * The gift's regular price. $49 is a holiday promotion (Kyle tg 17077,
 * 2026-12-18: "In the future, gifts will also be $99 so I just want it to be
 * clear that this $49 price is promotional"). While GIFT_PRICE_CENTS is below
 * this, every price display shows the promo label and the regular price struck
 * through; set GIFT_PRICE_CENTS back to 9900 and the label disappears.
 */
export const GIFT_REGULAR_PRICE_CENTS = 9900;
export const GIFT_PROMO_LABEL = "Holiday special";
export const GIFT_ON_PROMO = GIFT_PRICE_CENTS < GIFT_REGULAR_PRICE_CENTS;

/**
 * What the recipient gets: 30 days of Premium, starting the day they redeem
 * (Kyle 2026-12-12). No card needed; on day 30 they add one to keep going or
 * drop back to free. GIFT_INK and GIFT_TTS_CHARS are the month's allotment, for copy.
 */
export const GIFT_DAYS = 30;
export const GIFT_INK = 1500;
export const GIFT_TTS_CHARS = 60000;

/** Plain-English capacity lines, kept in step with the $99 plan's own copy. */
export const GIFT_BOOKS = PLAN_99.books;
export const GIFT_VOICE = PLAN_99.voiceMinutes;

/** A Stripe Checkout session id. The giver's link to their gift carries one; it is the only key to the code. */
export const GIFT_SESSION_SHAPE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

export const GIFT_NAME_MAX = 80;
export const GIFT_MESSAGE_MAX = 300;

/** What the card says when the giver leaves the note blank. */
export const DEFAULT_GIFT_MESSAGE = "You\u2019ve told these stories for years. Time to write them down.";

/** Crockford base32: no I, L, O or U, so a code read aloud or by hand survives. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const GIFT_CODE_LENGTH = 12; // 60 bits
const CODE_SHAPE = /^[0-9A-HJKMNP-TV-Z]{12}$/;

/** A fresh random code, stored form (12 characters, no dashes). */
export function generateGiftCode(random: (bytes: Uint8Array) => Uint8Array = (b) => globalThis.crypto.getRandomValues(b)): string {
  const bytes = random(new Uint8Array(GIFT_CODE_LENGTH));
  let out = "";
  // 256 is a multiple of 32, so masking to 5 bits keeps every character equally likely.
  for (let i = 0; i < GIFT_CODE_LENGTH; i++) out += ALPHABET[bytes[i] & 31];
  return out;
}

/**
 * What someone typed or pasted -> the stored form, or null if it cannot be a
 * code. Case, spaces, dashes and a leading "DSCRIBE" are ignored, and the
 * letters people confuse with digits (O, I, L) are read as 0 and 1.
 */
export function normalizeGiftCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (s.startsWith("DSCRIBE") && s.length === GIFT_CODE_LENGTH + 7) s = s.slice(7);
  s = s.replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODE_SHAPE.test(s) ? s : null;
}

/** Stored form -> how people see it: XXXX-XXXX-XXXX. */
export function formatGiftCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

/** Trim, collapse whitespace and cap a giver-supplied field; empty -> null. */
export function cleanGiftText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // Strip control characters (they would break the printed card and the share links).
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/[ \t]+/g, " ").trim();
  if (!text) return null;
  return text.slice(0, max);
}

/** The link a recipient opens. */
export function giftRedeemUrl(siteUrl: string, code: string): string {
  return `${siteUrl}/redeem?code=${formatGiftCode(code)}`;
}

/** Text the giver can send as-is (SMS / email body). */
export function giftShareText(input: { code: string; siteUrl: string; toName?: string | null; fromName?: string | null; message?: string | null }): string {
  const hi = input.toName ? `${input.toName}, ` : "";
  const lines = [
    `${hi}I got you a month of D.Scribe Premium. It turns the way you talk into a finished book.`,
    input.message ? `\n${input.message}` : "",
    `\nYour gift code: ${formatGiftCode(input.code)}`,
    `Claim it here: ${giftRedeemUrl(input.siteUrl, input.code)}`,
    input.fromName ? `\n- ${input.fromName}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}
