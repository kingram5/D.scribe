// Ad events for gift purchases (BMO 2026-12-12, for the Christmas gift ads).
//
// Gift buyers are guests: no account, so no sign-up event. The checkout start
// fires from the buy form (upgrade-ad.ts startGiftCheckoutAdEvent); the
// purchase fires on /gift/thanks, only from what Stripe itself confirmed on
// the server (paid, the amount actually charged), with a hash of the
// Checkout session id as the de-duplication id. A thank-you page reopened days later sends nothing.
import type { ConfirmedPurchase } from "@/lib/ad-events";

export const GIFT_AD_PLAN = "gift";
export const GIFT_PURCHASE_WINDOW_S = 2 * 86_400;

export type GiftSessionFacts = {
  id: string;
  payment_status: string | null;
  amount_total: number | null;
  currency: string | null;
  created: number;
};

export function giftPurchaseFor(session: GiftSessionFacts, nowSec: number = Math.floor(Date.now() / 1000)): ConfirmedPurchase | null {
  if (session.payment_status !== "paid") return null;
  if (typeof session.amount_total !== "number" || session.amount_total < 0) return null;
  if (!session.currency) return null;
  if (nowSec - session.created > GIFT_PURCHASE_WINDOW_S) return null;
  return { sessionId: session.id, plan: GIFT_AD_PLAN, value: session.amount_total / 100, currency: session.currency };
}

/**
 * The purchase for this visit to /gift/thanks. Links in our own emails carry
 * via=email (the giver's copy, the scheduled note): opening one, even on
 * another phone or computer inside the 2-day window, is a revisit, never a new
 * sale, so it sends nothing to the ad platforms (BMO 2026-12-20).
 */
export function giftPurchaseForVisit(session: GiftSessionFacts, via: string | undefined, nowSec?: number): ConfirmedPurchase | null {
  if (via === "email") return null;
  return giftPurchaseFor(session, nowSec);
}
