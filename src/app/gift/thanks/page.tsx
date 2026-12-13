import type { Metadata } from "next";
import Link from "next/link";
import { stripe } from "@/lib/stripe";
import { logger } from "@/lib/logger";
import { GIFT_KIND, giftById, markGiftPaid, type GiftRow } from "@/lib/gift-codes";
import { GiftReady } from "@/components/gift/GiftReady";
import { GiftPurchaseEvent } from "@/components/gift/GiftPurchaseEvent";
import { giftPurchaseFor } from "@/lib/gift-ad";
import type { ConfirmedPurchase } from "@/lib/ad-events";

// The giver lands here from Stripe Checkout. The session id in the link is the
// only key to the code, and only Stripe and the giver have it. The page checks
// the payment with Stripe itself and activates the code if the webhook hasn't
// yet, so it never shows "processing" just because the webhook is slow.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your D.scribe gift",
  robots: { index: false, follow: false },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-inter), var(--font-manrope), sans-serif";
const SESSION_SHAPE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

type View = { state: "ready"; gift: GiftRow; purchase: ConfirmedPurchase | null } | { state: "processing" } | { state: "refunded" } | { state: "missing" };

async function load(sessionId: string | undefined): Promise<View> {
  if (!sessionId || !SESSION_SHAPE.test(sessionId)) return { state: "missing" };
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const giftId = session.metadata?.gift_id;
    if (session.metadata?.kind !== GIFT_KIND || !giftId) return { state: "missing" };
    if (session.payment_status === "paid") await markGiftPaid(session);
    const gift = await giftById(giftId);
    if (!gift) return { state: "missing" };
    if (gift.status === "paid" || gift.status === "redeemed") return { state: "ready", gift, purchase: giftPurchaseFor(session) };
    if (gift.status === "pending") return { state: "processing" };
    return { state: "refunded" };
  } catch (err) {
    logger.error("Gift thanks page could not load the session", { route: "/gift/thanks", error: err });
    return { state: "processing" };
  }
}

export default async function GiftThanksPage({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id } = await searchParams;
  const view = await load(session_id);

  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#2C2419", color: "#F9F7F2", padding: "72px 20px 96px" }}>
      <div style={{ maxWidth: 640, margin: "0 auto" }}>
        <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 22, color: "#F9F7F2", textDecoration: "none" }}>
          <span style={{ color: "#C17A47" }}>D.</span> scribe
        </Link>

        {view.state === "ready" && <GiftReady gift={view.gift} />}
        {view.state === "ready" && view.purchase && <GiftPurchaseEvent purchase={view.purchase} />}

        {view.state === "processing" && (
          <Note title="Your payment is still going through.">
            This usually takes a few seconds. Refresh this page in a minute and your gift code will be here.
          </Note>
        )}

        {view.state === "refunded" && (
          <Note title="This gift was refunded.">
            The code no longer works. Questions? Write to <a href="mailto:kyle@d-scribe.app" style={{ color: "#C8C0B4" }}>kyle@d-scribe.app</a>.
          </Note>
        )}

        {view.state === "missing" && (
          <Note title="We couldn't find that gift.">
            If you just paid, write to{" "}
            <a href="mailto:kyle@d-scribe.app" style={{ color: "#C8C0B4" }}>kyle@d-scribe.app</a> with the email you paid with and we&apos;ll send your code.
          </Note>
        )}
      </div>
    </main>
  );
}

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: 56 }}>
      <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: 36, lineHeight: 1.15, margin: 0 }}>{title}</h1>
      <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: "#C8C0B4", marginTop: 16 }}>{children}</p>
    </div>
  );
}

