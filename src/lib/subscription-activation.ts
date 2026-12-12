// Turn a Stripe subscription into a paid plan on the user's wallet row.
// Moved out of the Stripe webhook (2026-12-12) so redeeming a gift month
// (src/lib/gift-redeem.ts) starts Premium the same way a checkout does.
// Money-path guard: this upsert never touches the refill columns
// (topups.test.ts reads this file).

import { stripe, TIER_INK } from "@/lib/stripe";
import { createServerClient } from "@/lib/supabase";
import { logger } from "@/lib/logger";
import { carryFreeInk } from "@/lib/carry-free-ink";

export async function activateSubscription(
  userId: string,
  tier: string,
  subscriptionId: string,
  customerId: string
) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  // dahlia (2026-04-22): billing-period fields moved off the subscription onto its items.
  const item = subscription.items.data[0];
  if (!item) throw new Error(`Subscription ${subscriptionId} has no items`);
  const periodStart = new Date(item.current_period_start * 1000).toISOString();
  const periodEnd = new Date(item.current_period_end * 1000).toISOString();

  const supabase = createServerClient();

  // Unspent free-trial Ink moves to the user's "extra" (refill) Ink before the
  // plan allotment overwrites ink_balance (Kyle 2026-12-01). Free-tier rows only,
  // once, never throws; it lives in src/lib/carry-free-ink.ts so the upsert
  // below still never touches refill columns (guarded in topups.test.ts).
  const carried = await carryFreeInk(supabase, userId);
  if (carried > 0) logger.info("Carried free-trial Ink into the new plan", { route: "subscription-activation", meta: { user_id: userId, carried } });

  const { error } = await supabase
    .from("ink_balances")
    .upsert({
      user_id: userId,
      tier,
      ink_balance: TIER_INK[tier] ?? 0,
      stripe_subscription_id: subscriptionId,
      stripe_customer_id: customerId,
      current_period_start: periodStart,
      current_period_end: periodEnd,
      tts_chars_used: 0,
      tts_period_start: new Date().toISOString(),
      ink_period_start: new Date().toISOString(),
    });
  if (error) throw new Error(`activateSubscription upsert failed: ${error.message}`);
}
