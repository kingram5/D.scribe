import type { Metadata } from "next";
import Link from "next/link";
import { GiftBuyForm } from "@/components/gift/GiftBuyForm";
import { GIFT_BOOKS, GIFT_DAYS, GIFT_INK, GIFT_ON_PROMO, GIFT_PRICE_CENTS, GIFT_PROMO_LABEL, GIFT_REGULAR_PRICE_CENTS, GIFT_VOICE } from "@/lib/gift-rules";
import { SITE_URL } from "@/lib/site";
import { foundingOfferForPage } from "@/lib/founding";
import { PLAN_99 } from "@/lib/tiers";

const price = `$${GIFT_PRICE_CENTS / 100}`;
const regular = `$${GIFT_REGULAR_PRICE_CENTS / 100}`;
// "for $49 (holiday special, regularly $99)" while the promo runs; plain price after.
const priceWithPromo = GIFT_ON_PROMO ? `${price} (${GIFT_PROMO_LABEL.toLowerCase()}, regularly ${regular})` : price;

export const metadata: Metadata = {
  title: "Give D.scribe as a Gift — Help Someone Write Their Book",
  description: `Give someone the book they keep talking about: ${GIFT_DAYS} days of D.scribe Premium for ${priceWithPromo}, enough for ${GIFT_BOOKS}. No card needed to redeem. You get a code and a printable card right away.`,
  alternates: { canonical: `${SITE_URL}/gift` },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-inter), var(--font-manrope), sans-serif";

// While Founding runs (Kyle 2026-12-16), a gift's month carries the Founding
// price: the recipient keeps it at $49 a month by adding a card. Otherwise the
// plan's regular price. The page regenerates with the seat count.
export const revalidate = 60; // = FOUNDING_PAGE_REVALIDATE in src/lib/founding.ts (a literal: Next reads it statically)

function keepGoing(foundingPrice: number | null): string {
  return foundingPrice
    ? `If they redeem while Founding seats last, they can keep it after that at the Founding price, $${foundingPrice}/month for as long as they stay, or simply stop.`
    : `After that they can keep going at $${PLAN_99.price}/month or simply stop.`;
}

const points = (foundingPrice: number | null): { title: string; body: string }[] => [
  { title: `${GIFT_DAYS} days of Premium`, body: `The full plan, with ${GIFT_INK.toLocaleString("en-US")} Ink: enough for ${GIFT_BOOKS}. They talk, T.H.E.O. asks the questions, and D.scribe shapes it into chapters.` },
  { title: "Voice included", body: `${GIFT_VOICE.charAt(0).toUpperCase()}${GIFT_VOICE.slice(1)} of T.H.E.O. reading their pages aloud.` },
  { title: "Starts when they're ready", body: `The code never expires, and the ${GIFT_DAYS} days start the day they redeem it. No card needed. ${keepGoing(foundingPrice)} Nothing charges them unless they choose to.` },
  { title: "Yours to hand over", body: "Right after checkout you get the code, a link, and a card you can print, text or email. No D.scribe account needed to buy." },
];

const STEPS = [
  "Add their name and a note if you like, then check out.",
  "You get the gift code and a printable card on the spot.",
  `They open the link, make a free account, and their ${GIFT_DAYS} days of Premium start.`,
];

export default async function GiftPage() {
  const founding = await foundingOfferForPage();
  const POINTS = points(founding ? founding.price : null);
  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#2C2419", color: "#F9F7F2", padding: "72px 20px 96px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 22, color: "#F9F7F2", textDecoration: "none" }}>
          <span style={{ color: "#C17A47" }}>D.</span> scribe
        </Link>
        <p style={{ fontFamily: sans, fontSize: 13, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#C17A47", marginTop: 48, marginBottom: 12 }}>
          Give it as a gift
        </p>
        <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(34px, 5vw, 54px)", lineHeight: 1.1, margin: 0 }}>
          Give someone the book they keep talking about.
        </h1>
        <p style={{ fontFamily: sans, fontSize: 17, lineHeight: 1.6, color: "#C8C0B4", marginTop: 20, maxWidth: 620 }}>
          Everyone knows someone with a book in them: the parent with the stories, the pastor with the sermons,
          the friend who has told you the idea a dozen times. D.scribe turns the way they already talk into a
          written book. You give them the start.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16, marginTop: 44 }}>
          {POINTS.map((p) => (
            <div key={p.title} style={{ border: "1px solid rgba(249,247,242,0.1)", borderRadius: 14, padding: "20px 22px", background: "rgba(249,247,242,0.03)" }}>
              <p style={{ fontFamily: serif, fontSize: 21, margin: 0 }}>{p.title}</p>
              <p style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.55, color: "#C8C0B4", marginTop: 8, marginBottom: 0 }}>{p.body}</p>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 64, maxWidth: 560 }}>
          <h2 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: 32, margin: "0 0 8px" }}>
            {price}, one time
          </h2>
          {GIFT_ON_PROMO && (
            <p style={{ fontFamily: sans, fontSize: 14, color: "#E6C18B", margin: "0 0 16px" }}>
              {GIFT_PROMO_LABEL}: regularly <s>{regular}</s>.
            </p>
          )}
          <ol style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.7, color: "#C8C0B4", marginTop: 0, marginBottom: 28, paddingLeft: 20, listStyle: "decimal" }}>
            {STEPS.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <GiftBuyForm price={price} />
          <p style={{ fontFamily: sans, fontSize: 13, lineHeight: 1.6, color: "#8F8677", marginTop: 20 }}>
            Gift codes never expire and can&apos;t be exchanged for cash. If they already pay for D.scribe, the gift becomes a {price} credit toward their next bill instead. If the code hasn&apos;t been used yet, we&apos;ll refund it in
            full: write to <a href="mailto:kyle@d-scribe.app" style={{ color: "#C8C0B4" }}>kyle@d-scribe.app</a>.
            Already have a code? <Link href="/redeem" style={{ color: "#C17A47" }}>Redeem it here</Link>.
          </p>
        </div>
      </div>
    </main>
  );
}
