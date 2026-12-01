// Founding 100: the public numbers and words, safe to import from client
// components (no Stripe, no server code). The live seat count comes from
// src/lib/founding.ts, which builds a FoundingOffer from the capped Stripe
// promotion code; every surface (top bar, hero link, pricing card, offer box,
// checkout note) prints from that one object, so no seat count is hard-coded.

/** What founding members pay per month ($99 plan minus the $50-off coupon). */
export const FOUNDING_MONTHLY = 49;

/** A live offer: on, with seats left. Never carries the Stripe promotion code id. */
export type FoundingOffer = {
  /** Founding price per month (FOUNDING_MONTHLY). */
  price: number;
  /** The $99 plan's regular price (PLAN_99.price). */
  regular: number;
  /** Seats in the offer (the promotion code's max_redemptions). */
  total: number;
  /** Seats still open; always > 0 on a FoundingOffer. */
  remaining: number;
};

/**
 * Height of the founding top bar in px. The home page's fixed nav moves down
 * by exactly this much while the bar shows. The phone hero padding in
 * globals.css (84px + 40px = 124px, "Founding 100 bar" block) uses the same 40.
 */
export const FOUNDING_BAR_HEIGHT = 40;

/** Shown above the Subscribe button on Stripe Checkout when the founding coupon is applied. */
export const FOUNDING_CHECKOUT_MESSAGE =
  `Founding 100: your $${FOUNDING_MONTHLY} a month is locked in for as long as you stay subscribed.`;

/**
 * Whether a visitor should be shown the Founding price. A paying Starter or Pro
 * subscriber who clicks the plan is switched in place to $99 with no coupon, so
 * showing them $49 is a promise we cannot keep: they see the plain $99. Premium
 * subscribers keep the Founding copy: Founding members ARE premium (paying $49,
 * so a plain $99 would be wrong for them), and for a full-price premium
 * subscriber the card is their current plan, so there is nothing to click.
 * Logged-out and free visitors, and anyone whose plan has not loaded yet, see it.
 */
export function showFoundingFor(tier: string | null | undefined, loaded: boolean): boolean {
  if (!loaded) return true;
  const t = (tier ?? "free").trim().toLowerCase();
  return t !== "starter" && t !== "pro";
}

/** "73 seats left" / "1 seat left" (desktop bar). */
export function seatsLeftText(remaining: number): string {
  return remaining === 1 ? "1 seat left" : `${remaining} seats left`;
}
