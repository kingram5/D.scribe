import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { GiftBuyForm } from "@/components/gift/GiftBuyForm";
import StepLoop from "@/components/landing/StepLoop";
import { GIFT_BOOKS, GIFT_DAYS, GIFT_INK, GIFT_ON_PROMO, GIFT_PRICE_CENTS, GIFT_PROMO_LABEL, GIFT_REGULAR_PRICE_CENTS, GIFT_VOICE } from "@/lib/gift-rules";
import { giftSeasonCopy } from "@/lib/gift-season";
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

// Direction B (Kyle 2026-12-22, tg 17283): the card leads, then what talking turns
// into, then the questions givers ask, then the offer.
const INK = "#F9F7F2";
const BODY = "#C8C0B4";
const COPPER = "#C17A47";
const GOLD = "#E6C18B";
const MUTED = "#8F8677";
const LINE = "rgba(249,247,242,0.1)";

const h2Style = { fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(26px, 3.6vw, 34px)", lineHeight: 1.2, margin: "0 0 14px" } as const;
const text = { fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: BODY, margin: "0 0 14px" } as const;
const small = { fontFamily: sans, fontSize: 13, lineHeight: 1.45, color: BODY } as const;
const cardStyle = { border: `1px solid ${LINE}`, borderRadius: 14, padding: "20px 22px", background: "rgba(249,247,242,0.03)" } as const;

function GiftButton({ marginTop }: { marginTop: number }) {
  return (
    <a href="#give" style={{ display: "block", boxSizing: "border-box", maxWidth: 420, textAlign: "center", fontFamily: sans, fontSize: 16, fontWeight: 600, lineHeight: "20px", color: "#1E1810", background: COPPER, borderRadius: 999, padding: "14px 28px", marginTop, textDecoration: "none" }}>
      Gift it for {price}
    </a>
  );
}

const Section = ({ children }: { children: ReactNode }) => <section style={{ marginTop: 56 }}>{children}</section>;

// The home page's demo loop on its cream band, full width, fading in and out of
// this page's brown (Kyle 2026-12-24). The loop is styled for cream only.
const CREAM = "#F7F0E3";
const fade = (to: "top" | "bottom") => `linear-gradient(to ${to}, #2C2419, #4F3A28 22%, #836549 42%, #B4967A 60%, #DAC5AB 77%, #EFE4D2 90%, ${CREAM})`;

function GiftDemo() {
  return (
    <section aria-labelledby="gift-demo" style={{ width: "100vw", marginLeft: "calc(50% - 50vw)", marginTop: 40 }}>
      <div aria-hidden="true" style={{ height: 110, background: fade("bottom") }} />
      <div style={{ background: CREAM, color: "#2C2419", padding: "20px 16px 32px" }}>
        <h2 id="gift-demo" style={{ ...h2Style, fontSize: "clamp(26px, 4.4vw, 46px)", textAlign: "center", margin: "0 0 16px" }}>Here&apos;s how it works for them</h2>
        <StepLoop />
      </div>
      <div aria-hidden="true" style={{ height: 110, background: fade("top") }} />
    </section>
  );
}

const Mail = () => <a href="mailto:kyle@d-scribe.app" style={{ color: BODY, whiteSpace: "nowrap" }}>kyle@d-scribe.app</a>;

function keepGoing(foundingPrice: number | null): string {
  return foundingPrice
    ? `keep Premium at the Founding price of $${foundingPrice}/month if they redeemed while Founding seats last`
    : `keep Premium at $${PLAN_99.price}/month`;
}

const fears = (foundingPrice: number | null, arriveQuestion: string): { q: string; a: string }[] => [
  { q: "Will they actually do it?", a: `There's no blank page and no weekly assignment. They talk when they feel like it, and their ${GIFT_DAYS} days don't start until they redeem. If they never redeem it, email us and you get your ${price} back.` },
  { q: "Is it too techy for them?", a: "They sign in with their email. We send them a link, so there's no password, and no card." },
  { q: "Will they get charged later?", a: `No. You pay ${price} once. Nothing is billed to them. After ${GIFT_DAYS} days they can stop, carry on with the free plan, or ${keepGoing(foundingPrice)}.` },
  { q: "Will it sound like them?", a: "It's written from what they said, in their words. They read every chapter and change anything that's off." },
  { q: arriveQuestion, a: "The code and a printable card are yours the minute you pay. Print it, text it or email it." },
];

const questions = (foundingPrice: number | null): { q: string; a: string }[] => [
  { q: "Is it a printed book?", a: "No. They get their chapters as a manuscript they can read, edit and download as a PDF or Word file. Printing isn't included." },
  { q: "Who sees their stories?", a: "They do. Their chapters stay in their account. If they want you to read them, they can download the file and send it to you." },
  ...(foundingPrice
    ? [{ q: "What does \u201CFounding\u201D mean?", a: `It's our early-member price. If they redeem while Founding seats last, they can keep Premium afterwards for $${foundingPrice}/month.` }]
    : []),
  { q: "What if they already use D.scribe?", a: `If they already pay for D.scribe, the gift becomes a ${price} credit toward their next bill instead.` },
  { q: "Do they have to write?", a: "No blank page and no weekly assignment. T.H.E.O. asks, they answer out loud, and D.scribe writes the chapters. They'll tap and type a little, like signing in or changing a word they want different." },
];

export default async function GiftPage() {
  const founding = await foundingOfferForPage();
  const foundingPrice = founding ? founding.price : null;
  // Called here (it reads the clock), not at module level: the page regenerates every minute and the Christmas copy must switch itself off.
  const season = giftSeasonCopy();
  const includes = [
    `${GIFT_DAYS} days of Premium, starting the day they redeem.`,
    `Enough for ${GIFT_BOOKS} (${GIFT_INK.toLocaleString("en-US")} Ink).`,
    `${GIFT_VOICE.charAt(0).toUpperCase()}${GIFT_VOICE.slice(1)} of read-aloud, so they can hear their chapters.`,
    "The code never expires. No card needed from them.",
  ];
  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#2C2419", color: INK, padding: "clamp(16px, 4vw, 56px) 20px 64px", overflowX: "clip" }}>
      <div style={{ maxWidth: 620, margin: "0 auto" }}>
        {/* The pill is the one buy button the cookie banner can never cover on a short phone screen: keep it. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 36 }}>
          <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 22, color: INK, textDecoration: "none" }}>
            <span style={{ color: COPPER }}>D.</span> scribe
          </Link>
          <a href="#give" style={{ fontFamily: sans, fontSize: 14, fontWeight: 600, lineHeight: "20px", color: "#1E1810", background: COPPER, borderRadius: 999, padding: "8px 16px", textDecoration: "none", whiteSpace: "nowrap" }}>
            Gift it - {price}
          </a>
        </div>

        {/* Everything down to the first big button has to end above the cookie banner (y = 409 on a 393 x 660 phone). Measure before adding a line. */}
        <Image
          src="/gift/card-inside-sample.png"
          alt="Inside a sample gift card. It reads: You've told these stories for years. Time to write them down. From Tom and Ellie."
          width={900}
          height={344}
          priority
          sizes="(max-width: 640px) 60vw, 360px"
          style={{ display: "block", width: "clamp(200px, 55%, 340px)", height: "auto", margin: "clamp(10px, 2.6vw, 36px) auto 0", borderRadius: 6, transform: "rotate(-1.6deg)", boxShadow: "0 10px 24px rgba(0,0,0,0.45)" }}
        />
        <p style={{ fontFamily: sans, fontSize: 12, fontWeight: 700, lineHeight: 1.5, letterSpacing: "0.08em", textTransform: "uppercase", color: COPPER, margin: "clamp(14px, 3vw, 36px) 0 4px" }}>
          {season.eyebrow}
        </p>
        <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(26px, 5vw, 46px)", lineHeight: 1.14, margin: 0 }}>
          Hand them the card. They talk. <span style={{ color: COPPER }}>It becomes their book.</span>
        </h1>
        <p style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.45, color: INK, margin: "clamp(8px, 1.4vw, 16px) 0 0" }}>
          T.H.E.O., our interviewer, asks the questions. D.scribe writes the chapters in their own words.
        </p>
        <p style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.4, color: GOLD, margin: "8px 0 0" }}>
          {GIFT_ON_PROMO ? <>Holiday price: <b style={{ color: INK, fontWeight: 600 }}>{price} once</b>, regularly <s>{regular}</s>.</> : <b style={{ color: INK, fontWeight: 600 }}>{price} once.</b>}
        </p>
        <GiftButton marginTop={12} />
        <p style={{ ...small, margin: "10px 0 0", maxWidth: 420 }}>
          Nothing is billed to them. {season.arrival}
        </p>

        {/* Kyle's picture (change 5). It sits under the first button on purpose: above it, the button drops behind the cookie banner. */}
        <Image
          src="/gift/porch-story.jpg"
          alt="A father laughs as he tells his son a story on a porch swing, with D.Scribe recording on the phone in his hand."
          width={1240}
          height={827}
          sizes="(max-width: 660px) 92vw, 620px"
          style={{ display: "block", width: "100%", height: "auto", borderRadius: 12, marginTop: 32, boxShadow: "0 10px 30px rgba(0,0,0,0.35)" }}
        />

        <GiftDemo />

        <Section>
          <h2 style={h2Style}>What you get the minute you pay</h2>
          <Image
            src="/gift/card-sample.jpg"
            alt="Sample gift card, a green book cover titled The Stories of Harold, with the gift code covered"
            width={720}
            height={900}
            sizes="260px"
            style={{ display: "block", width: 260, maxWidth: "100%", height: "auto", borderRadius: 10, margin: "4px auto 0" }}
          />
          <p style={{ ...small, color: MUTED, textAlign: "center", margin: "10px 0 20px" }}>Sample shown. Yours carries the real code, and their name if you add it.</p>
          <ul style={{ ...text, paddingLeft: 20, listStyle: "disc" }}>
            <li>A gift code and a link to redeem it.</li>
            <li>A card picture to text or email.</li>
            <li>{season.printRow}</li>
          </ul>
          <GiftButton marginTop={18} />
        </Section>

        <Section>
          <h2 style={h2Style}>Here&apos;s what talking turns into.</h2>
          <Image
            src="/gift/chapter-illustration.jpg"
            alt="Illustration of a chapter titled The First Team: I told those boys the same thing I tell everybody. Kiddo, say it again, and this time, mean it."
            width={900}
            height={452}
            sizes="(max-width: 660px) 92vw, 620px"
            style={{ display: "block", width: "100%", height: "auto", borderRadius: 12, boxShadow: "0 10px 30px rgba(0,0,0,0.35)" }}
          />
          <p style={{ ...small, color: GOLD, margin: "10px 0 16px" }}>Illustration from our film. Not a customer&apos;s book.</p>
          <p style={text}>
            Chapter by chapter, in their words. They read it, change anything they want, and download it as a PDF or Word file. It&apos;s a file, not a printed book.
          </p>
        </Section>

        <Section>
          <h2 style={h2Style}>What givers usually ask first</h2>
          <div style={{ display: "grid", gap: 12 }}>
            {fears(foundingPrice, season.arriveQuestion).map((f) => (
              <div key={f.q} style={cardStyle}>
                <h3 style={{ fontFamily: serif, fontWeight: 400, fontSize: 20, lineHeight: 1.3, margin: "0 0 6px" }}>{f.q}</h3>
                <p style={{ ...text, fontSize: 15, lineHeight: 1.55, margin: 0 }}>{f.a}</p>
              </div>
            ))}
          </div>
        </Section>

        <section id="give" style={{ ...cardStyle, borderColor: "rgba(193,122,71,0.4)", padding: "24px 20px", marginTop: 56, scrollMarginTop: 16 }}>
          <h2 style={{ ...h2Style, fontSize: 32, margin: "0 0 8px" }}>{price}, one time</h2>
          {GIFT_ON_PROMO && (
            <p style={{ fontFamily: sans, fontSize: 14, color: GOLD, margin: "0 0 12px" }}>
              {GIFT_PROMO_LABEL}: regularly <s>{regular}</s>.
            </p>
          )}
          <p style={{ fontFamily: sans, fontSize: 16, fontWeight: 500, lineHeight: 1.5, color: INK, margin: "0 0 6px" }}>
            You pay {price} once. Nothing is billed to them.
          </p>
          <p style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.5, color: INK, margin: "0 0 20px" }}>
            {season.arrival} {season.handOver}
          </p>
          <GiftBuyForm price={price} />
          <ul style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.7, color: BODY, margin: "24px 0 0", paddingLeft: 20, listStyle: "disc" }}>
            {includes.map((s) => <li key={s}>{s}</li>)}
          </ul>
        </section>
        <p style={{ ...small, lineHeight: 1.6, color: MUTED, margin: "14px 0 0" }}>
          Gift codes never expire and can&apos;t be exchanged for cash. If they already pay for D.scribe, the gift becomes a {price} credit toward their next bill instead. If the code hasn&apos;t been redeemed yet, we&apos;ll refund it in full: write to <Mail />.
        </p>

        <Section>
          <h2 style={h2Style}>More questions</h2>
          <div style={{ borderTop: `1px solid ${LINE}` }}>
            {questions(foundingPrice).map((f) => (
              <details key={f.q} style={{ borderBottom: `1px solid ${LINE}`, padding: "14px 0" }}>
                <summary style={{ cursor: "pointer", fontFamily: serif, fontSize: 18, lineHeight: 1.4, padding: "4px 0" }}>{f.q}</summary>
                <p style={{ ...text, fontSize: 15, lineHeight: 1.55, margin: "8px 0 0" }}>{f.a}</p>
              </details>
            ))}
          </div>
        </Section>

        <Section>
          <h2 style={h2Style}>{season.closing}</h2>
          <GiftButton marginTop={6} />
        </Section>

        <footer style={{ ...small, lineHeight: 1.9, color: MUTED, marginTop: 48, paddingTop: 20, borderTop: `1px solid ${LINE}` }}>
          <p style={{ margin: 0 }}>Already have a code? {/* full load: src/lib/gift-privacy.ts */}{/* eslint-disable-next-line @next/next/no-html-link-for-pages */}<a href="/redeem" style={{ color: COPPER }}>Redeem it here</a>.</p>
          <p style={{ margin: 0 }}>
            <Link href="/legal/terms" style={{ color: BODY }}>Terms</Link> &middot; <Link href="/legal/privacy" style={{ color: BODY }}>Privacy</Link> &middot; <Link href="/legal/refunds" style={{ color: BODY }}>Refunds</Link> &middot; <Mail />
          </p>
        </footer>
      </div>
    </main>
  );
}
