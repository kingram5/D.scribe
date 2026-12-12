// Redeeming a gift code: 30 days of Premium (Kyle 2026-12-12: "a one time
// subscription code that would last for 30 days and then whoever received the
// gift would just be on a subscription that would need to be renewed").
//
// How it lands, by where the recipient stands:
// - No live subscription: a real Stripe subscription on the plan price in a
//   30-day free trial with NO card. If they add a card before day 30 it renews
//   like any plan; if not, Stripe cancels it and the existing
//   customer.subscription.deleted handler drops them back to free.
// - Already in a trial (an earlier gift): 30 more days on the same trial.
// - Already paying: the gift's price as a credit on their Stripe balance, so
//   their next bill is covered.
//
// Money-path guards (keep through any refactor):
// - The code is claimed for one user in SQL BEFORE any Stripe call
//   (claimGift), so one code can never start two months.
// - Every Stripe write carries an idempotency key per gift, so a retry after a
//   crash resumes instead of starting a second trial or a second credit.
// - A claim is handed back only when the failure came BEFORE the first Stripe
//   write was attempted (a timeout can still have landed); after that it stays
//   with the user and a retry resumes.
// - A retry recognises its own work (the trial's metadata.gift_id, the
//   extension's gift_<id> mark) and never extends twice from one code.

import type Stripe from "stripe";
import { stripe, planPriceFor } from "@/lib/stripe";
import { PLAN_99_TIER } from "@/lib/tiers";
import { createServerClient } from "@/lib/supabase";
import { logger } from "@/lib/logger";
import { activateSubscription } from "@/lib/subscription-activation";
import { GIFT_PRICE_CENTS, formatGiftCode } from "@/lib/gift-rules";
import {
  claimGift,
  finishGiftRedeem,
  releaseGiftClaim,
  type GiftKind,
  type GiftRefund,
} from "@/lib/gift-codes";

const DAY_SECONDS = 86_400;

export type GiftLanding = { kind: GiftKind; premiumUntil: string | null };

export type RedeemResult =
  | { ok: true; already: boolean; landing: GiftLanding }
  | { ok: false; outcome: "used" | "unpaid" | "void" | "not_found" };

type Applied = GiftLanding & { subscriptionId: string | null; balanceTxn: string | null };

const iso = (seconds: number | null | undefined) => (seconds ? new Date(seconds * 1000).toISOString() : null);

const customerOf = (sub: Stripe.Subscription) => (typeof sub.customer === "string" ? sub.customer : sub.customer.id);

/** Claim the code, then start (or extend, or credit) Premium. */
export async function redeemGiftForUser(code: string, user: { id: string; email?: string | null }): Promise<RedeemResult> {
  const claim = await claimGift(code, user.id);
  if (claim.outcome === "already_yours") {
    return { ok: true, already: true, landing: { kind: claim.kind ?? "trial", premiumUntil: claim.premiumUntil } };
  }
  if (claim.outcome !== "claimed" || !claim.giftId) {
    return { ok: false, outcome: claim.outcome === "claimed" ? "not_found" : claim.outcome };
  }

  const giftId = claim.giftId;
  const state = { stripeChanged: false };
  try {
    const applied = await applyGift(
      { giftId, code, days: claim.grantDays, amountCents: claim.amountCents || GIFT_PRICE_CENTS },
      user,
      state,
    );
    const finished = await finishGiftRedeem(giftId, user.id, applied);
    if (!finished) {
      logger.error("Gift applied in Stripe but the code row did not move to redeemed", {
        route: "gift-redeem",
        meta: { gift_id: giftId, user_id: user.id, kind: applied.kind },
      });
    }
    return { ok: true, already: false, landing: { kind: applied.kind, premiumUntil: applied.premiumUntil } };
  } catch (err) {
    if (!state.stripeChanged) {
      await releaseGiftClaim(giftId, user.id).catch((releaseErr) =>
        logger.error("Could not hand a gift claim back after a failed redeem", {
          route: "gift-redeem",
          meta: { gift_id: giftId, user_id: user.id },
          error: releaseErr,
        }),
      );
    }
    throw err;
  }
}

async function applyGift(
  gift: { giftId: string; code: string; days: number; amountCents: number },
  user: { id: string; email?: string | null },
  state: { stripeChanged: boolean },
): Promise<Applied> {
  const supabase = createServerClient();
  const { data: wallet, error } = await supabase
    .from("ink_balances")
    .select("stripe_customer_id, stripe_subscription_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(`gift redeem wallet read failed: ${error.message}`);

  const key = `gift-${gift.giftId}`;
  const now = Math.floor(Date.now() / 1000);

  if (wallet?.stripe_subscription_id) {
    const sub = await stripe.subscriptions.retrieve(wallet.stripe_subscription_id as string);

    const mark = `gift_${gift.giftId}`;
    if (sub.metadata?.gift_id === gift.giftId) {
      // This gift's own trial (a retry after the code row failed to update).
      return { kind: "trial", premiumUntil: iso(sub.trial_end), subscriptionId: sub.id, balanceTxn: null };
    }
    if (sub.metadata?.[mark]) {
      // This gift already extended the trial (a retry).
      return { kind: "extended", premiumUntil: iso(sub.trial_end), subscriptionId: sub.id, balanceTxn: null };
    }

    if (sub.status === "trialing") {
      const trialEnd = Math.max(sub.trial_end ?? now, now) + gift.days * DAY_SECONDS;
      state.stripeChanged = true;
      await stripe.subscriptions.update(
        sub.id,
        { trial_end: trialEnd, proration_behavior: "none", metadata: { [mark]: "extended" } },
        { idempotencyKey: `${key}-extend` },
      );
      return { kind: "extended", premiumUntil: iso(trialEnd), subscriptionId: sub.id, balanceTxn: null };
    }

    // Any other subscription that still exists (paying, behind on payment,
    // paused, mid-setup) keeps being THE subscription: the gift becomes a credit
    // on its next bill, so a customer never ends up with two.
    if (sub.status !== "canceled" && sub.status !== "incomplete_expired") {
      state.stripeChanged = true;
      const txn = await stripe.customers.createBalanceTransaction(
        customerOf(sub),
        {
          amount: -gift.amountCents,
          currency: "usd",
          description: `D.scribe gift ${formatGiftCode(gift.code)}`,
          metadata: { gift_id: gift.giftId, user_id: user.id },
        },
        { idempotencyKey: `${key}-credit` },
      );
      return { kind: "credit", premiumUntil: null, subscriptionId: sub.id, balanceTxn: txn.id };
    }
    // canceled / incomplete_expired: nothing live to build on, start fresh below.
  }

  const price = planPriceFor(PLAN_99_TIER);
  if (!price.ok || !price.price) throw new Error(`gift redeem: no plan price (${price.ok ? "empty" : price.error})`);

  state.stripeChanged = true;
  let customerId = (wallet?.stripe_customer_id as string | null) ?? null;
  if (!customerId) {
    const customer = await stripe.customers.create(
      { email: user.email ?? undefined, metadata: { user_id: user.id } },
      { idempotencyKey: `${key}-customer` },
    );
    customerId = customer.id;
  }

  const sub = await stripe.subscriptions.create(
    {
      customer: customerId,
      items: [{ price: price.price }],
      trial_period_days: gift.days,
      // No card on file at day 30 = the subscription cancels, never charges.
      trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      payment_settings: { save_default_payment_method: "on_subscription" },
      metadata: { kind: "gift", gift_id: gift.giftId, user_id: user.id, tier: PLAN_99_TIER },
    },
    { idempotencyKey: `${key}-trial` },
  );

  await activateSubscription(user.id, PLAN_99_TIER, sub.id, customerId);
  return { kind: "trial", premiumUntil: iso(sub.trial_end), subscriptionId: sub.id, balanceTxn: null };
}

/**
 * A gift payment was refunded or disputed AFTER the code was used. Our refund
 * policy is "full refund until redeemed", so this should be rare. End the
 * gifted month only where that is clean: a trial this gift started, still in
 * its trial, with no card added. Everything else is logged for a person to
 * look at. Never throws: the webhook must still return cleanly.
 */
export async function endRefundedGift(refund: GiftRefund): Promise<void> {
  try {
    if (refund.kind === "trial" && refund.subscriptionId) {
      const sub = await stripe.subscriptions.retrieve(refund.subscriptionId);
      // A card added under Billing lands on the customer, not the subscription:
      // check both, so someone who chose to keep paying is never cancelled.
      let customerCard = false;
      if (sub.status === "trialing" && !sub.default_payment_method) {
        const customer = await stripe.customers.retrieve(sub.customer as string);
        customerCard = !("deleted" in customer && customer.deleted) && !!(customer as Stripe.Customer).invoice_settings?.default_payment_method;
      }
      if (sub.status === "trialing" && !sub.default_payment_method && !customerCard) {
        await stripe.subscriptions.cancel(sub.id);
        logger.warn("Refunded gift: ended its unpaid trial", {
          route: "gift-redeem",
          meta: { subscription: sub.id, user_id: refund.userId },
        });
        return;
      }
    }
    logger.error("Refunded gift was already used: needs a manual look", {
      route: "gift-redeem",
      meta: { user_id: refund.userId, kind: refund.kind ?? "(claimed, not finished)", subscription: refund.subscriptionId },
    });
  } catch (err) {
    logger.error("Refunded gift: could not end the gifted month", {
      route: "gift-redeem",
      meta: { user_id: refund.userId, subscription: refund.subscriptionId },
      error: err,
    });
  }
}
