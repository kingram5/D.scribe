// Gift codes, server side (Kyle 2026-12-12). Rules and formatting:
// src/lib/gift-rules.ts. Table + SQL functions: supabase/migrations/034_gift_codes.sql.
//
// Money-path guards (keep through any refactor):
// - A gift session is handled BEFORE the subscription branch of the webhook and
//   returns there: it must never reach activateSubscription or partner bookkeeping.
// - Marking paid is idempotent: only a pending row flips to paid, so a webhook
//   replay and the thanks page doing the same work can't double anything.
// - The grant goes into the extra buckets only (topup_*), inside one SQL
//   transaction with the claim (redeem_gift_code).
// - A refunded gift payment is caught by clawback_gift_payment and RETURNS
//   before revokeEntitlement, so buying a gift can never cost the giver their plan.

import type Stripe from "stripe";
import { createServerClient } from "@/lib/supabase";
import { logger } from "@/lib/logger";
import { GIFT_INK, GIFT_TTS_CHARS, generateGiftCode } from "@/lib/gift-rules";

export const GIFT_KIND = "gift";

export type GiftRow = {
  id: string;
  code: string;
  status: "pending" | "paid" | "redeemed" | "void" | "clawed_back";
  stripe_session_id: string | null;
  from_name: string | null;
  to_name: string | null;
  message: string | null;
  grant_ink: number;
  grant_tts_chars: number;
  paid_at: string | null;
};

const GIFT_COLUMNS = "id, code, status, stripe_session_id, from_name, to_name, message, grant_ink, grant_tts_chars, paid_at";

/** Insert a pending gift with a fresh code. Retries on the (astronomically rare) code collision. */
export async function createPendingGift(input: {
  fromName: string | null;
  toName: string | null;
  message: string | null;
}): Promise<{ id: string; code: string }> {
  const supabase = createServerClient();
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateGiftCode();
    const { data, error } = await supabase
      .from("gift_codes")
      .insert({
        code,
        status: "pending",
        from_name: input.fromName,
        to_name: input.toName,
        message: input.message,
        grant_ink: GIFT_INK,
        grant_tts_chars: GIFT_TTS_CHARS,
      })
      .select("id, code")
      .single();
    if (!error && data) return { id: data.id as string, code: data.code as string };
    if (error?.code !== "23505") throw new Error(`gift insert failed: ${error?.message ?? "no row"}`);
  }
  throw new Error("gift insert failed: code collisions");
}

/** Record the Checkout session on the pending row (so the thanks page can find it). */
export async function attachGiftSession(giftId: string, sessionId: string): Promise<void> {
  const supabase = createServerClient();
  const { error } = await supabase
    .from("gift_codes")
    .update({ stripe_session_id: sessionId })
    .eq("id", giftId)
    .eq("status", "pending");
  if (error) throw new Error(`gift session attach failed: ${error.message}`);
}

function paymentIntentId(session: Stripe.Checkout.Session): string | null {
  return typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
}

/**
 * Flip a gift from pending to paid once Stripe says the money is in.
 * Idempotent: a paid, redeemed or voided row is left alone.
 * Returns true when this call did the flip.
 */
export async function markGiftPaid(session: Stripe.Checkout.Session): Promise<boolean> {
  const giftId = session.metadata?.gift_id;
  if (session.metadata?.kind !== GIFT_KIND || !giftId) {
    logger.error("Gift session with unusable metadata: code NOT activated", {
      route: "gift",
      meta: { session: session.id, gift_id: giftId ?? "(missing)" },
    });
    return false;
  }
  if (session.payment_status !== "paid") {
    // Delayed payment methods: the async_payment_succeeded event finishes the job.
    logger.warn("Gift session completed but not paid yet", { route: "gift", meta: { session: session.id, status: session.payment_status } });
    return false;
  }

  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("gift_codes")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      stripe_session_id: session.id,
      stripe_payment_intent: paymentIntentId(session),
      amount_cents: session.amount_total ?? null,
      buyer_email: session.customer_details?.email?.slice(0, 320) ?? null,
    })
    .eq("id", giftId)
    .eq("status", "pending")
    .select("id");
  if (error) throw new Error(`gift mark paid failed: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

export async function giftForSession(sessionId: string): Promise<GiftRow | null> {
  const supabase = createServerClient();
  const { data } = await supabase.from("gift_codes").select(GIFT_COLUMNS).eq("stripe_session_id", sessionId).maybeSingle();
  return (data as GiftRow | null) ?? null;
}

export async function giftById(giftId: string): Promise<GiftRow | null> {
  const supabase = createServerClient();
  const { data } = await supabase.from("gift_codes").select(GIFT_COLUMNS).eq("id", giftId).maybeSingle();
  return (data as GiftRow | null) ?? null;
}

export type RedeemOutcome = "redeemed" | "already_yours" | "used" | "unpaid" | "void" | "not_found";

/** Claim + grant in one SQL transaction. The ink_balances row must exist first (ensureBalance). */
export async function redeemGift(code: string, userId: string): Promise<{ outcome: RedeemOutcome; ink: number; ttsChars: number }> {
  const supabase = createServerClient();
  const { data, error } = await supabase.rpc("redeem_gift_code", { p_code: code, p_user_id: userId });
  if (error) throw new Error(`redeem_gift_code failed: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("redeem_gift_code returned no row");
  return {
    outcome: row.out_outcome as RedeemOutcome,
    ink: Number(row.out_ink ?? 0),
    ttsChars: Number(row.out_tts_chars ?? 0),
  };
}

/**
 * Refund / chargeback of a payment. 'none' = not a gift payment (carry on with
 * the other refund paths); anything else = it was a gift, and the caller stops.
 */
export async function clawbackGiftPayment(paymentIntent: string): Promise<"none" | "voided" | "clawed_back" | "already"> {
  const supabase = createServerClient();
  const { data, error } = await supabase.rpc("clawback_gift_payment", { p_payment_intent: paymentIntent });
  if (error) {
    // Migration 034 not applied yet: no gift can exist, so this is not a gift
    // payment. Never block the subscription and top-up refund paths on it.
    if (error.code === "PGRST202" || error.code === "42883") {
      logger.warn("clawback_gift_payment missing (migration 034 not applied); treating as not a gift", { route: "gift" });
      return "none";
    }
    throw new Error(`clawback_gift_payment failed: ${error.message}`);
  }
  const result = typeof data === "string" ? data : "none";
  return result === "voided" || result === "clawed_back" || result === "already" ? result : "none";
}
