import type { Metadata } from "next";
import Link from "next/link";
import { logger } from "@/lib/logger";
import { giftForSession } from "@/lib/gift-codes";
import { GIFT_SESSION_SHAPE } from "@/lib/gift-rules";
import { SAMPLE_GIFT, giftSampleAllowed } from "@/lib/gift-card/sample";
import { GiftPrintSheet } from "@/components/gift/GiftPrintSheet";

// "Print it" from the giver's gift page: one letter page that folds into a card.
// Same key as the thanks page (the Stripe Checkout session id); ?sample=1 shows
// a made-up gift on previews and local dev only.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Print your D.scribe gift card",
  robots: { index: false, follow: false },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-manrope), var(--font-inter), sans-serif";

export default async function GiftPrintPage({ searchParams }: { searchParams: Promise<{ session_id?: string; sample?: string }> }) {
  const { session_id, sample } = await searchParams;
  const useSample = sample === "1" && giftSampleAllowed();

  let toName: string | null = null;
  let key: string | null = null;
  if (useSample) {
    toName = SAMPLE_GIFT.to_name;
    key = "sample=1";
  } else if (session_id && GIFT_SESSION_SHAPE.test(session_id)) {
    try {
      const gift = await giftForSession(session_id);
      if (gift && (gift.status === "paid" || gift.status === "redeemed")) {
        toName = gift.to_name;
        key = `session=${encodeURIComponent(session_id)}`;
      }
    } catch (err) {
      logger.error("Gift print page could not load the gift", { route: "/gift/print", error: err });
    }
  }

  return (
    <main className="gift-print-page" style={{ minHeight: "100dvh", backgroundColor: "#F8F5EF", color: "#2C2419", padding: "40px 20px 80px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto" }}>
        <Link href="/" className="gift-print-screen" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 26, color: "#2C2419", textDecoration: "none" }}>
          <span style={{ color: "#C17A47" }}>D.</span> scribe
        </Link>
        {key ? (
          <GiftPrintSheet coverSrc={`/api/gift/card?${key}&variant=cover`} plateSrc={`/api/gift/card?${key}&variant=plate`} toName={toName} />
        ) : (
          <div style={{ marginTop: 56 }}>
            <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: 36, margin: 0 }}>We couldn&apos;t find that gift.</h1>
            <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: "#5C5345", marginTop: 16 }}>
              Open the print link from your gift page or your receipt email. Need help? Write to{" "}
              <a href="mailto:kyle@d-scribe.app" style={{ color: "#A4612F" }}>kyle@d-scribe.app</a>.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
