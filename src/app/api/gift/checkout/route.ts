import { NextRequest, NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { SITE_URL } from "@/lib/site";
import { GIFT_KIND, attachGiftSession, createPendingGift } from "@/lib/gift-codes";
import {
  GIFT_INK,
  GIFT_MESSAGE_MAX,
  GIFT_NAME_MAX,
  GIFT_PRICE_CENTS,
  GIFT_TTS_CHARS,
  cleanGiftText,
  formatGiftCode,
} from "@/lib/gift-rules";

// Buy a gift (Kyle 2026-12-12). Guest checkout: the giver needs no D.Scribe
// account. The code is minted now as a pending row and only works once the
// webhook (or the thanks page) sees the payment. No promotion codes, no
// customer record, no partner attribution: a gift earns no commission.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const limit = await checkRateLimit(`ip:${clientIp(req)}`, "gift-checkout", 10, 60 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many tries. Please wait a few minutes and try again." }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const { from_name, to_name, message } = body as { from_name?: unknown; to_name?: unknown; message?: unknown };
  const fromName = cleanGiftText(from_name, GIFT_NAME_MAX);
  const toName = cleanGiftText(to_name, GIFT_NAME_MAX);
  const note = cleanGiftText(message, GIFT_MESSAGE_MAX);

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || SITE_URL;

  try {
    const gift = await createPendingGift({ fromName, toName, message: note });
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      // Card covers Apple Pay and Google Pay; every option here settles at once,
      // so the code is live the moment the giver lands on the thanks page.
      payment_method_types: ["card"],
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: GIFT_PRICE_CENTS,
            product_data: {
              name: "D.Scribe gift",
              description: `${GIFT_INK.toLocaleString("en-US")} Ink + ${GIFT_TTS_CHARS.toLocaleString("en-US")} voice characters for the person you give it to. Never expires.`,
            },
          },
        },
      ],
      payment_intent_data: {
        // Shows on the giver's Stripe receipt and on the payment in the Stripe
        // dashboard, so a lost code can always be found again.
        description: `D.Scribe gift code ${formatGiftCode(gift.code)} (redeem at ${SITE_URL.replace("https://", "")}/redeem)`,
        metadata: { kind: GIFT_KIND, gift_id: gift.id },
      },
      success_url: `${siteUrl}/gift/thanks?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${siteUrl}/gift`,
      metadata: { kind: GIFT_KIND, gift_id: gift.id },
    });
    await attachGiftSession(gift.id, session.id);
    return NextResponse.json({ url: session.url });
  } catch (err) {
    logger.error("Gift checkout failed", { route: "/api/gift/checkout", error: err });
    return NextResponse.json({ error: "Checkout is not available right now. Please try again shortly." }, { status: 503 });
  }
}
