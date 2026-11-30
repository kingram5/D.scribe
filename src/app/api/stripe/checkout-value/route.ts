import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { requireAuth } from "@/lib/auth";
import { stripe } from "@/lib/stripe";

/**
 * GET /api/stripe/checkout-value?session_id=cs_...
 *
 * The amount a finished Stripe Checkout session actually charged, so the dashboard
 * can send ad-platform Purchase events with the real value (founding and creator
 * codes change the price, so the client cannot know it). Read-only.
 *
 * Answers only for a paid (or fully discounted) subscription session that belongs
 * to the signed-in user (metadata.user_id, set by /api/stripe/checkout). Anything
 * else is a 404 with no detail. Returns { value, currency } and nothing personal.
 */
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  const sessionId = req.nextUrl.searchParams.get("session_id") ?? "";
  if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
    if (session.metadata?.user_id !== user.id || session.mode !== "subscription" || !paid) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const value = Math.max(0, (session.amount_total ?? 0) / 100);
    const currency = (session.currency ?? "usd").toUpperCase();
    return NextResponse.json({ value, currency });
  } catch (err) {
    logger.warn("checkout-value lookup failed", { route: "/api/stripe/checkout-value", meta: { user_id: user.id }, error: err });
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
