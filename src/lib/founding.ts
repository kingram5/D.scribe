// Founding 100 intro offer (Kyle 2026-11-27: "Let's go founding offer 1").
// The first 100 subscribers to the $99 plan pay $49/month for as long as their
// subscription stays active.
//
// Stripe holds the whole offer:
//   - coupon "Founding 100": $50 off, duration forever, limited to the D.scribe
//     Premium product (the $99 plan). $99 - $50 = $49.
//   - public promotion code (STRIPE_FOUNDING_PROMO_CODE, e.g. FOUNDING100) with
//     max_redemptions = 100. Stripe enforces the cap, so the seat count is real.
//
// Two switches, both needed, both Kyle's word on launch day:
//   1. FOUNDING_OFFER=true in the server environment;
//   2. the public promotion code exists and is active in Stripe.
// Either one missing = no banner, no automatic discount, checkout unchanged.
//
// Stripe counts a seat when a checkout completes and never gives it back on a
// cancel, so "first 100" means the first 100 people who actually subscribed.

import { unstable_cache } from "next/cache";
import { logger } from "@/lib/logger";
import { stripe } from "@/lib/stripe";
import { PLAN_99, plan99 } from "@/lib/tiers";
import { FOUNDING_MONTHLY, type FoundingOffer } from "@/lib/founding-offer";

export { FOUNDING_MONTHLY, type FoundingOffer } from "@/lib/founding-offer";

export function foundingOn(): boolean {
  return (process.env.FOUNDING_OFFER ?? "").trim().toLowerCase() === "true";
}

export function foundingCode(): string {
  return (process.env.STRIPE_FOUNDING_PROMO_CODE ?? "").trim();
}

export const FOUNDING_COUNTDOWN_DEFAULT_START = "2026-11-30";
export const FOUNDING_COUNTDOWN_DAILY_DROP = 3;
export const FOUNDING_COUNTDOWN_TIMEZONE = "America/Chicago";

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CENTRAL_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: FOUNDING_COUNTDOWN_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar date (YYYY-MM-DD) for `now` in US Central time (CST/CDT, America/Chicago). */
export function centralDateString(now: number = Date.now()): string {
  if (!Number.isFinite(now)) return "";
  const parts = CENTRAL_DATE_FMT.formatToParts(new Date(now));
  const y = parts.find((p) => p.type === "year")?.value ?? "";
  const m = parts.find((p) => p.type === "month")?.value ?? "";
  const d = parts.find((p) => p.type === "day")?.value ?? "";
  return y && m && d ? `${y}-${m}-${d}` : "";
}

function parseCalendarDay(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const m = ISO_DATE_RE.exec(String(raw).trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(utcMs / DAY_MS);
}

export type FoundingStatus = {
  promoId: string;
  total: number;
  remaining: number;
};

type PromoLike = {
  id: string;
  active: boolean;
  max_redemptions: number | null;
  times_redeemed: number;
  metadata?: Record<string, string> | null;
};

/**
 * Manual nightly countdown start date (YYYY-MM-DD in Central time).
 * Stripe promotion code metadata `countdown_start` takes precedence (editable
 * in Stripe without a redeploy); otherwise reads
 * `FOUNDING_COUNTDOWN_START` from the server environment, defaulting to
 * `FOUNDING_COUNTDOWN_DEFAULT_START` ("2026-11-30").
 *
 * The count is always recomputed from this date: remaining = total - redeemed
 * - perNight * (Central midnights since start). There is no pause switch here:
 * "off" (or any invalid date) clears the countdown and every dropped seat comes
 * back at once. To freeze the number from today on, the start date has to move
 * forward one day at each midnight (each day moved restores perNight seats,
 * cancelling that night's drop); to resume, stop moving it. Never change start
 * and per-night in the same edit: both rewrite every past night together.
 */
export function foundingCountdownStart(promo?: Pick<PromoLike, "metadata"> | null): string {
  const fromMeta = promo?.metadata?.countdown_start;
  if (fromMeta != null && String(fromMeta).trim() !== "") return String(fromMeta).trim();
  const fromEnv = (process.env.FOUNDING_COUNTDOWN_START ?? "").trim();
  if (fromEnv !== "") return fromEnv;
  return FOUNDING_COUNTDOWN_DEFAULT_START;
}

/**
 * Seats removed each night at midnight CST/Central time (defaults to 3).
 * Override via Stripe metadata `countdown_per_night` or env `FOUNDING_COUNTDOWN_PER_NIGHT`.
 * Applies to every night since the start date, so changing it, or setting "0",
 * moves the count at once (it is not a pause: "0" restores all dropped seats).
 */
export function foundingCountdownPerNight(promo?: Pick<PromoLike, "metadata"> | null): number {
  const fromMeta = promo?.metadata?.countdown_per_night;
  const raw =
    fromMeta != null && String(fromMeta).trim() !== ""
      ? String(fromMeta).trim()
      : (process.env.FOUNDING_COUNTDOWN_PER_NIGHT ?? "").trim();
  if (!raw) return FOUNDING_COUNTDOWN_DAILY_DROP;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : FOUNDING_COUNTDOWN_DAILY_DROP;
}

/**
 * Seats removed by the manual nightly countdown as of `now` (epoch ms or a
 * `YYYY-MM-DD` Central date): `perNight` (default 3) for every midnight CST
 * that has passed since `startDate`. Unset, invalid, or future start date = 0.
 */
export function countdownDroppedSeats(
  startDate: string | null | undefined,
  now: number | string = Date.now(),
  perNight: number = FOUNDING_COUNTDOWN_DAILY_DROP,
): number {
  if (!Number.isInteger(perNight) || perNight <= 0) return 0;
  const startDay = parseCalendarDay(startDate);
  if (startDay === null) return 0;
  const todayStr = typeof now === "string" ? now : centralDateString(now);
  const todayDay = parseCalendarDay(todayStr);
  if (todayDay === null || todayDay <= startDay) return 0;
  return (todayDay - startDay) * perNight;
}

/** Seats from a Stripe promotion code, adjusted by the nightly countdown. No cap or inactive = not a founding offer. */
export function seatsFrom(
  promo: PromoLike | undefined | null,
  now: number | string = Date.now(),
): FoundingStatus | null {
  if (!promo || !promo.active) return null;
  const total = promo.max_redemptions;
  if (!total || total <= 0) return null;
  const dropped = countdownDroppedSeats(
    foundingCountdownStart(promo),
    now,
    foundingCountdownPerNight(promo),
  );
  const remaining = Math.max(0, total - (promo.times_redeemed ?? 0) - dropped);
  return { promoId: promo.id, total, remaining };
}

const CACHE_MS = 60_000;
let cache: { at: number; key: string; value: FoundingStatus | null } | null = null;

/** Test hook. */
export function resetFoundingCache() {
  cache = null;
}

/** One uncached read of the capped promotion code. Any failure = null (no offer). */
async function lookupFoundingStatus(
  code: string,
  now: number | string = Date.now(),
): Promise<FoundingStatus | null> {
  try {
    const list = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
    return seatsFrom(list.data[0] as unknown as PromoLike | undefined, now);
  } catch (err) {
    logger.warn("Founding offer lookup failed; banner hidden, checkout unchanged", {
      route: "founding",
      meta: { code },
      error: err,
    });
    return null;
  }
}

/**
 * Live seat count, cached for a minute per server instance. Any failure
 * returns null, which hides the banner and leaves checkout exactly as it was:
 * the offer must never cost a sale or show a made-up number.
 */
export async function foundingStatus(now: number = Date.now()): Promise<FoundingStatus | null> {
  if (!foundingOn()) return null;
  const code = foundingCode();
  if (!code) return null;
  const cstDay = centralDateString(now);
  const key = [
    code,
    (process.env.FOUNDING_COUNTDOWN_START ?? "").trim(),
    (process.env.FOUNDING_COUNTDOWN_PER_NIGHT ?? "").trim(),
    cstDay,
  ].join("|");
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.value;

  const value = await lookupFoundingStatus(code, cstDay);
  cache = { at: now, key, value };
  return value;
}

/**
 * The public offer from a seat count: on only with the $99 plan live and seats
 * left. This is the one definition of "on" for every page and /api/founding.
 * The promotion code id stays server-side (checkout reads foundingStatus).
 */
export function foundingOfferFrom(status: FoundingStatus | null): FoundingOffer | null {
  if (!plan99() || !status || status.total <= 0 || status.remaining <= 0) return null;
  // Manual public seat limit. Keep lower live counts and leave checkout unchanged.
  const remaining = Math.min(82, status.remaining);
  return { price: FOUNDING_MONTHLY, regular: PLAN_99.price, total: status.total, remaining };
}

/** How stale a page's seat count may get, in seconds (pages regenerate this often while the offer is on). */
export const FOUNDING_PAGE_REVALIDATE = 60;

// Next's data cache, so a static or hourly page that shows the offer
// regenerates every FOUNDING_PAGE_REVALIDATE seconds instead of freezing the
// seat count it was built with. The code, countdown config, and CST calendar
// date are arguments so they are in the cache key (instant rollover at
// midnight CST, 60s reuse within the same day).
const cachedPageOffer = unstable_cache(
  async (
    code: string,
    _startEnv: string,
    _perNightEnv: string,
    cstDay: string,
  ): Promise<FoundingOffer | null> => foundingOfferFrom(await lookupFoundingStatus(code, cstDay)),
  ["founding-100-offer"],
  { revalidate: FOUNDING_PAGE_REVALIDATE },
);

/**
 * The offer for a server-rendered public page, or null.
 *
 * Off (no $99 plan, FOUNDING_OFFER not "true", or no promotion code) returns
 * before touching the cache or Stripe, so the page keeps its own static or
 * hourly schedule and renders exactly as it did before this existed. Both env
 * switches are server variables: on Vercel they take effect on the next
 * deploy, which is also when the pages pick up the 60-second schedule.
 */
export async function foundingOfferForPage(now: number = Date.now()): Promise<FoundingOffer | null> {
  if (!plan99() || !foundingOn()) return null;
  const code = foundingCode();
  if (!code) return null;
  const startEnv = (process.env.FOUNDING_COUNTDOWN_START ?? "").trim();
  const perNightEnv = (process.env.FOUNDING_COUNTDOWN_PER_NIGHT ?? "").trim();
  const cstDay = centralDateString(now);
  try {
    return await cachedPageOffer(code, startEnv, perNightEnv, cstDay);
  } catch (err) {
    logger.warn("Founding offer cache read failed; offer hidden", { route: "founding", error: err });
    return null;
  }
}
