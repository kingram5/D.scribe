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
 * Manual seat count (Kyle 2026-11-29): the promotion code's metadata key
 * `seats_taken` holds the number of founding members Kyle reports, edited in
 * the Stripe dashboard (no redeploy). The page uses whichever is higher, that
 * number or Stripe's own redemption count, so it can count members who joined
 * outside checkout but can never show more seats than Stripe really has left.
 * A missing, non-numeric or negative value is ignored.
 */
export function manualSeatsTaken(promo: Pick<PromoLike, "metadata"> | null | undefined): number {
  const raw = promo?.metadata?.seats_taken;
  if (raw == null || String(raw).trim() === "") return 0;
  const n = Number(String(raw).trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Seats from a Stripe promotion code. No cap or inactive = not a founding offer. */
export function seatsFrom(promo: PromoLike | undefined | null): FoundingStatus | null {
  if (!promo || !promo.active) return null;
  const total = promo.max_redemptions;
  if (!total || total <= 0) return null;
  const taken = Math.max(promo.times_redeemed ?? 0, manualSeatsTaken(promo));
  const remaining = Math.max(0, total - taken);
  return { promoId: promo.id, total, remaining };
}

const CACHE_MS = 60_000;
let cache: { at: number; key: string; value: FoundingStatus | null } | null = null;

/** Test hook. */
export function resetFoundingCache() {
  cache = null;
}

/** One uncached read of the capped promotion code. Any failure = null (no offer). */
async function lookupFoundingStatus(code: string): Promise<FoundingStatus | null> {
  try {
    const list = await stripe.promotionCodes.list({ code, active: true, limit: 1 });
    return seatsFrom(list.data[0] as unknown as PromoLike | undefined);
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
  if (cache && cache.key === code && now - cache.at < CACHE_MS) return cache.value;

  const value = await lookupFoundingStatus(code);
  cache = { at: now, key: code, value };
  return value;
}

/**
 * The public offer from a seat count: on only with the $99 plan live and seats
 * left. This is the one definition of "on" for every page and /api/founding.
 * The promotion code id stays server-side (checkout reads foundingStatus).
 */
export function foundingOfferFrom(status: FoundingStatus | null): FoundingOffer | null {
  if (!plan99() || !status || status.total <= 0 || status.remaining <= 0) return null;
  return { price: FOUNDING_MONTHLY, regular: PLAN_99.price, total: status.total, remaining: status.remaining };
}

/** How stale a page's seat count may get, in seconds (pages regenerate this often while the offer is on). */
export const FOUNDING_PAGE_REVALIDATE = 60;

// Next's data cache, so a static or hourly page that shows the offer
// regenerates every FOUNDING_PAGE_REVALIDATE seconds instead of freezing the
// seat count it was built with. The code is an argument, so it is in the key.
const cachedPageOffer = unstable_cache(
  async (code: string): Promise<FoundingOffer | null> => foundingOfferFrom(await lookupFoundingStatus(code)),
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
export async function foundingOfferForPage(): Promise<FoundingOffer | null> {
  if (!plan99() || !foundingOn()) return null;
  const code = foundingCode();
  if (!code) return null;
  try {
    return await cachedPageOffer(code);
  } catch (err) {
    logger.warn("Founding offer cache read failed; offer hidden", { route: "founding", error: err });
    return null;
  }
}
