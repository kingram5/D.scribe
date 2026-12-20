import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { stripe } from "@/lib/stripe";
import { logger } from "@/lib/logger";
import { GIFT_KIND, giftById, markGiftPaid, type GiftRow } from "@/lib/gift-codes";
import { GiftReady, type GiftEmailInfo } from "@/components/gift/GiftReady";
import { GiftPurchaseEvent } from "@/components/gift/GiftPurchaseEvent";
import { giftPurchaseForVisit } from "@/lib/gift-ad";
import type { ConfirmedPurchase } from "@/lib/ad-events";
import { GIFT_SESSION_SHAPE } from "@/lib/gift-rules";
import { giftEmailState, sendGiftBuyerCopy } from "@/lib/gift-delivery";

// The giver lands here from Stripe Checkout. The session id in the link is the
// only key to the code, and only Stripe and the giver have it. The page checks
// the payment with Stripe itself and activates the code if the webhook hasn't
// yet, so it never shows "processing" just because the webhook is slow.
// Links in our own emails add via=email: a revisit, so no ad purchase event.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your D.scribe gift",
  robots: { index: false, follow: false },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-manrope), var(--font-inter), sans-serif";

type View =
  | { state: "ready"; gift: GiftRow; purchase: ConfirmedPurchase | null; email: GiftEmailInfo }
  | { state: "processing" }
  | { state: "refunded" }
  | { state: "missing" };

async function load(sessionId: string | undefined, via: string | undefined): Promise<View> {
  if (!sessionId || !GIFT_SESSION_SHAPE.test(sessionId)) return { state: "missing" };
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const giftId = session.metadata?.gift_id;
    if (session.metadata?.kind !== GIFT_KIND || !giftId) return { state: "missing" };
    if (session.payment_status === "paid") await markGiftPaid(session);
    const gift = await giftById(giftId);
    if (!gift) return { state: "missing" };
    if (gift.status === "paid" || gift.status === "redeemed") {
      const email = await giftEmailState(sessionId);
      return { state: "ready", gift, purchase: giftPurchaseForVisit(session, via), email };
    }
    if (gift.status === "pending") return { state: "processing" };
    return { state: "refunded" };
  } catch (err) {
    logger.error("Gift thanks page could not load the session", { route: "/gift/thanks", error: err });
    return { state: "processing" };
  }
}

export default async function GiftThanksPage({ searchParams }: { searchParams: Promise<{ session_id?: string; via?: string }> }) {
  const { session_id, via } = await searchParams;
  const view = await load(session_id, via);

  // The giver's copy of the card, if the webhook hasn't sent it yet (claimed in the DB, so it goes once).
  if (view.state === "ready" && view.gift.status === "paid" && session_id) {
    after(() => sendGiftBuyerCopy(session_id).then(() => undefined));
  }

  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#F8F5EF", color: "#2C2419", padding: "40px 20px 96px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 26, color: "#2C2419", textDecoration: "none" }}>
            <span style={{ color: "#C17A47" }}>D.</span> scribe
          </Link>
          {view.state === "ready" && <span style={{ fontFamily: sans, fontSize: 15, color: "#8A8070" }}>Gift ready</span>}
        </div>

        {view.state === "ready" && <GiftReady gift={view.gift} sessionId={session_id ?? null} email={view.email} />}
        {view.state === "ready" && view.purchase && <GiftPurchaseEvent purchase={view.purchase} />}

        {view.state === "processing" && (
          <Note title="Your payment is still going through.">
            This usually takes a few seconds. Refresh this page in a minute and your gift code will be here.
          </Note>
        )}

        {view.state === "refunded" && (
          <Note title="This gift was refunded.">
            The code no longer works. Questions? Write to <a href="mailto:kyle@d-scribe.app" style={{ color: "#A4612F" }}>kyle@d-scribe.app</a>.
          </Note>
        )}

        {view.state === "missing" && (
          <Note title="We couldn't find that gift.">
            If you just paid, write to{" "}
            <a href="mailto:kyle@d-scribe.app" style={{ color: "#A4612F" }}>kyle@d-scribe.app</a> with the email you paid with and we&apos;ll send your code.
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
      <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: "#5C5345", marginTop: 16 }}>{children}</p>
    </div>
  );
}
