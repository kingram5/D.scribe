import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GiftReady } from "@/components/gift/GiftReady";
import { SAMPLE_GIFT, giftSampleAllowed } from "@/lib/gift-card/sample";

// The giver's gift page with a made-up gift (BMO 2026-12-20), so the card, the
// share sheet and the print page can be tried on a Vercel preview without a
// purchase. No database, no Stripe, nothing is sent ("Email it for me" only
// pretends). 404 on production.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sample D.scribe gift",
  robots: { index: false, follow: false },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-manrope), var(--font-inter), sans-serif";

export default function GiftSamplePage() {
  if (!giftSampleAllowed()) notFound();
  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#F8F5EF", color: "#2C2419", padding: "40px 20px 96px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 26, color: "#2C2419", textDecoration: "none" }}>
            <span style={{ color: "#C17A47" }}>D.</span> scribe
          </Link>
          <span style={{ fontFamily: sans, fontSize: 15, color: "#8A8070" }}>Sample</span>
        </div>
        <GiftReady gift={SAMPLE_GIFT} sessionId={null} email={{ enabled: true, delivery: null, buyerEmail: null, copyComing: false }} />
      </div>
    </main>
  );
}
