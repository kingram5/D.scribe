import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { stripe, TIER_INK, tierForPrice } from "@/lib/stripe";
import { createServerClient } from "@/lib/supabase";
import { logger } from "@/lib/logger";
import { grantTopupPurchase, clawbackTopupPurchase } from "@/lib/topup-purchases";
import { isTopupSku, renewalRefillPayload } from "@/lib/topups";
import { attributeCheckout, recordInvoiceCommission, voidCommissionsForPayment } from "@/lib/partners";
import { carryFreeInk } from "@/lib/carry-free-ink";
import { GIFT_KIND, clawbackGiftPayment, markGiftPaid } from "@/lib/gift-codes";

// Creator-program bookkeeping always runs AFTER the entitlement work and can
// never undo or fail it: a partner bug must not cost anyone their paid plan.
async function partnerSideEffect(label: string, eventId: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (err) {
    logger.error(`Partner bookkeeping failed: ${label}`, { route: "/api/stripe/webhook", meta: { event_id: eventId }, error: err });
  }
}

export const dynamic = "force-dynamic";

async function activateSubscription(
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
  if (carried > 0) logger.info("Carried free-trial Ink into the new plan", { route: "/api/stripe/webhook", meta: { user_id: userId, carried } });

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

// Zero spendable Ink but keep the tier — used when a payment fails and the
// subscription enters dunning. A later successful charge refills via
// invoice.payment_succeeded, so the tier stays the source of truth.
//
// Stripe does not guarantee delivery order: a stale past_due event can arrive
// after the payment that cured it. When the subscription is known, check its
// LIVE status and skip the freeze if it has since recovered.
async function freezeInk(customerId: string, subscriptionId?: string | null) {
  if (subscriptionId) {
    try {
      const live = await stripe.subscriptions.retrieve(subscriptionId);
      if (live.status === "active" || live.status === "trialing") {
        logger.warn("Skipping Ink freeze — subscription has recovered", {
          route: "/api/stripe/webhook",
          meta: { customer: customerId, subscription: subscriptionId },
        });
        return;
      }
    } catch { /* can't confirm recovery — freeze as before */ }
  }
  const supabase = createServerClient();
  const { data: balance } = await supabase
    .from("ink_balances").select("user_id").eq("stripe_customer_id", customerId).single();
  if (!balance) return;
  await supabase.from("ink_balances").update({ ink_balance: 0 }).eq("user_id", balance.user_id);
}

// Fully revoke paid entitlement (refund or chargeback): drop to free, zero Ink,
// unlink the subscription.
async function revokeEntitlement(customerId: string) {
  const supabase = createServerClient();
  const { data: balance } = await supabase
    .from("ink_balances").select("user_id").eq("stripe_customer_id", customerId).single();
  if (!balance) return;
  await supabase.from("ink_balances")
    .update({ tier: "free", ink_balance: 0, stripe_subscription_id: null })
    .eq("user_id", balance.user_id);
}

async function handleStripeEvent(event: Stripe.Event) {
  const supabase = createServerClient();

  // Gift purchases (src/lib/gift-codes.ts). Handled first and returned from:
  // a gift is a guest one-time payment and must never reach the subscription
  // activation or the partner bookkeeping below. Delayed payment methods finish
  // on async_payment_succeeded.
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.metadata?.kind === GIFT_KIND) {
      await markGiftPaid(session);
      return;
    }
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.user_id;
    const kind = session.metadata?.kind;
    const sku = session.metadata?.sku;
    const tier = session.metadata?.tier;

    if (kind === "topup") {
      if (!userId || !isTopupSku(sku)) {
        logger.error("topup checkout.session.completed with unusable metadata — credits NOT granted", {
          route: "/api/stripe/webhook",
          meta: { event_id: event.id, session: session.id, user_id: userId ?? "(missing)", sku: sku ?? "(missing)" },
        });
      } else {
        await grantTopupPurchase({
          userId,
          sku,
          stripeSessionId: session.id,
          paymentIntent: typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id ?? null,
          amountCents: session.amount_total ?? 0,
        });
      }
    } else if (userId && tier && TIER_INK[tier] != null) {
      await activateSubscription(
        userId,
        tier,
        session.subscription as string,
        session.customer as string
      );
    } else {
      // Missing or unrecognised metadata can't heal on retry — do NOT write a
      // paid tier with 0 Ink; scream instead so the session can be repaired.
      logger.error("checkout.session.completed with unusable metadata — subscription NOT activated", {
        route: "/api/stripe/webhook",
        meta: { event_id: event.id, session: session.id, user_id: userId ?? "(missing)", tier: tier ?? "(missing)" },
      });
    }

    // Kyle 2026-09-25: refills earn no commission; plan payments do (via invoices).
    await partnerSideEffect("checkout attribution", event.id, () => attributeCheckout(session));
  }

  if (event.type === "customer.subscription.updated") {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId = subscription.customer as string;
    const goodStanding =
      subscription.status === "active" || subscription.status === "trialing";

    if (!goodStanding) {
      // past_due / unpaid / canceled / incomplete_expired — freeze spendable Ink
      // so a lapsed subscriber can't keep burning AI spend during dunning.
      await freezeInk(customerId, subscription.id);
      logger.warn("Subscription not in good standing — froze Ink", {
        route: "/api/stripe/webhook",
        meta: { customer: customerId, status: subscription.status },
      });
    } else {
      const priceId = subscription.items.data[0]?.price.id;
      const newTier = tierForPrice(priceId);

      if (newTier) {
        const { data: balance } = await supabase
          .from("ink_balances")
          .select("user_id")
          .eq("stripe_customer_id", customerId)
          .single();

        if (balance) {
          await activateSubscription(
            balance.user_id,
            newTier,
            subscription.id,
            customerId
          );
        }
      }
    }
  }

  if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId = subscription.customer as string;

    const { data: balance } = await supabase
      .from("ink_balances")
      .select("user_id, comp_partner")
      .eq("stripe_customer_id", customerId)
      .single();

    if (balance) {
      // an active creator partner who cancels a paid plan falls back to their comp Premium
      const comp = balance.comp_partner === true;
      const { error } = await supabase
        .from("ink_balances")
        .update({
          tier: comp ? "premium" : "free",
          ink_balance: comp ? TIER_INK.premium : 0,
          stripe_subscription_id: null,
          tts_chars_used: 0,
          tts_period_start: new Date().toISOString(),
        })
        .eq("user_id", balance.user_id);
      if (error) throw new Error(`subscription.deleted downgrade failed: ${error.message}`);
    }
  }

  // Plan A: billing-aligned Ink reset. On each subscription invoice (initial +
  // renewals), refill Ink to the tier allotment with NO rollover, and advance
  // the Ink period. Keyed off invoice.customer (stable across API versions) +
  // billing_reason, so we avoid the dahlia invoice-shape churn.
  if (event.type === "invoice.payment_succeeded") {
    const invoice = event.data.object as Stripe.Invoice;
    const customerId = invoice.customer as string | null;
    const reason = invoice.billing_reason; // 'subscription_create' | 'subscription_cycle' | ...
    const isSubscriptionInvoice =
      reason === "subscription_create" ||
      reason === "subscription_cycle" ||
      reason === "subscription_update";

    if (customerId && isSubscriptionInvoice) {
      const { data: balance } = await supabase
        .from("ink_balances")
        .select("user_id, tier")
        .eq("stripe_customer_id", customerId)
        .single();

      if (balance && TIER_INK[balance.tier] != null) {
        const { error } = await supabase
          .from("ink_balances")
          .update(renewalRefillPayload(balance.tier))
          .eq("user_id", balance.user_id);
        if (error) throw new Error(`invoice refill failed: ${error.message}`);
      }

      await partnerSideEffect("invoice commission", event.id, () => recordInvoiceCommission(invoice));
    }
  }

  // Failed renewal/charge — the subscription is now past_due and Stripe is in its
  // dunning retry window. Freeze spendable Ink so a non-paying account can't keep
  // burning AI spend; the tier is retained so a successful retry refills cleanly
  // via invoice.payment_succeeded.
  if (event.type === "invoice.payment_failed") {
    const invoice = event.data.object as Stripe.Invoice;
    const customerId = invoice.customer as string | null;
    if (customerId) {
      const rawSub = (invoice as Stripe.Invoice & { subscription?: string | Stripe.Subscription | null }).subscription;
      const subscriptionId = typeof rawSub === "string" ? rawSub : rawSub?.id ?? null;
      await freezeInk(customerId, subscriptionId);
      logger.warn("Invoice payment failed — froze Ink", {
        route: "/api/stripe/webhook",
        meta: { customer: customerId, invoice: invoice.id },
      });
    }
  }

  // Refund or chargeback. Top-up packs claw back their own bucket and leave
  // the subscription wallet alone. Subscription refunds still revoke access.
  if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
    let customerId: string | null = null;
    let paymentIntent: string | null = null;
    if (event.type === "charge.refunded") {
      const charge = event.data.object as Stripe.Charge;
      const fullyRefunded = charge.refunded === true || charge.amount_refunded >= charge.amount;
      if (!fullyRefunded) {
        logger.warn("Partial refund — entitlement retained", {
          route: "/api/stripe/webhook",
          meta: { charge: charge.id, refunded: charge.amount_refunded, total: charge.amount },
        });
        return;
      }
      customerId = charge.customer as string | null;
      paymentIntent = typeof charge.payment_intent === "string"
        ? charge.payment_intent
        : charge.payment_intent?.id ?? null;
    } else {
      const dispute = event.data.object as Stripe.Dispute;
      const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
      paymentIntent = typeof dispute.payment_intent === "string"
        ? dispute.payment_intent
        : dispute.payment_intent?.id ?? null;
      if (chargeId) {
        const charge = await stripe.charges.retrieve(chargeId);
        customerId = charge.customer as string | null;
        if (!paymentIntent) {
          paymentIntent = typeof charge.payment_intent === "string"
            ? charge.payment_intent
            : charge.payment_intent?.id ?? null;
        }
      }
    }
    if (paymentIntent) {
      const pi = paymentIntent;
      // A refunded gift voids its code (or takes back a redeemed grant) and stops
      // here: it must never fall through to revoking the giver's own plan.
      const gift = await clawbackGiftPayment(pi);
      if (gift !== "none") {
        logger.warn("Gift payment refunded/disputed", {
          route: "/api/stripe/webhook",
          meta: { payment_intent: pi, type: event.type, result: gift },
        });
        return;
      }
      await partnerSideEffect("void commission", event.id, () => voidCommissionsForPayment(pi));
      const clawed = await clawbackTopupPurchase(paymentIntent);
      if (clawed) {
        logger.warn("Top-up refunded/disputed — clawed back credits", {
          route: "/api/stripe/webhook",
          meta: { payment_intent: paymentIntent, type: event.type },
        });
        return;
      }
    }
    if (customerId) {
      await revokeEntitlement(customerId);
      logger.warn("Charge refunded/disputed — revoked entitlement", {
        route: "/api/stripe/webhook",
        meta: { customer: customerId, type: event.type },
      });
    }
  }
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  const sig = req.headers.get("stripe-signature");

  if (!sig) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    logger.error("Stripe webhook signature verification failed", {
      route: "/api/stripe/webhook",
      error: err,
    });
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const supabase = createServerClient();

  // Idempotency, two-phase: claim the event first (so concurrent deliveries
  // can't double-process), but only mark it processed AFTER the handler
  // succeeds. A handler failure leaves processed=false, so Stripe's retry
  // re-runs the work instead of short-circuiting into a no-op — the old
  // single-phase check permanently lost a paid upgrade on one transient error.
  const { error: insertError } = await supabase
    .from("stripe_events")
    .insert({ id: event.id, type: event.type });

  if (insertError) {
    if (insertError.code === "23505") {
      // Duplicate delivery. Only a no-op if the original attempt FINISHED.
      const { data: existing } = await supabase
        .from("stripe_events")
        .select("processed")
        .eq("id", event.id)
        .single();
      if (existing?.processed) {
        return NextResponse.json({ received: true });
      }
      // fall through: previous attempt died mid-handler — re-run it
    } else {
      logger.error("Failed to log Stripe event", { route: "/api/stripe/webhook", meta: { event_id: event.id }, error: insertError });
      return NextResponse.json({ error: "Event logging failed" }, { status: 500 });
    }
  }

  try {
    await handleStripeEvent(event);
  } catch (err) {
    logger.error("Stripe event handler failed — leaving event unprocessed for retry", {
      route: "/api/stripe/webhook",
      meta: { event_id: event.id, type: event.type },
      error: err,
    });
    return NextResponse.json({ error: "Event handling failed" }, { status: 500 });
  }

  const { error: markError } = await supabase
    .from("stripe_events")
    .update({ processed: true })
    .eq("id", event.id);
  if (markError) {
    // Worst case here is a re-run of an idempotent handler, not lost work.
    logger.error("Failed to mark Stripe event processed", {
      route: "/api/stripe/webhook",
      meta: { event_id: event.id },
      error: markError,
    });
  }

  return NextResponse.json({ received: true });
}
