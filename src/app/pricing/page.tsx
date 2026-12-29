import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import PlanButton, { NotPaying, PlanFooter, type Tier } from "@/components/pricing/PlanButton";
import { CreatorCodeBox } from "@/components/partners/CreatorCodeBox";
import { PLANS, PLAN_99, PLAN_99_TIER, plan99, plansV2, INK_PER_PUBLISHER_READY_BOOK } from "@/lib/tiers";
import Plan99Note from "@/components/pricing/Plan99Note";
import FoundingBanner from "@/components/pricing/FoundingBanner";
import FoundingBar from "@/components/founding/FoundingBar";
import FoundingGate from "@/components/founding/FoundingGate";
import PlanPrice from "@/components/founding/PlanPrice";
import GiftPlanCard from "@/components/gift/GiftPlanCard";
import { foundingOfferForPage } from "@/lib/founding";
import type { FoundingOffer } from "@/lib/founding-offer";
import PublicMobileMenu from "@/components/landing/PublicMobileMenu";
import { SITE_URL } from "@/lib/site";
import { GHOSTWRITER_COST, GHOSTWRITER_COST_SENTENCE } from "@/lib/ghostwriter-cost";
import { APP_ID, graph, jsonLd, softwareApplicationNode, webPageNode } from "@/lib/structured-data";

// NEXT_PUBLIC_PLAN_99: one plan for new sign-ups (docs/plan-99-switch-day.md).
// Every ONE branch below is the single-plan page; the other branch is the
// three-plan page exactly as it was.
const ONE = plan99();
const FROM = ONE ? PLAN_99.price : PLANS.starter.price;
const INK_99 = PLAN_99.ink.toLocaleString("en-US");

const META_TITLE = ONE ? `Pricing: One Plan, $${FROM} a Month` : `Pricing — AI Book Writing Plans Starting at $${FROM}`;
const SOCIAL_TITLE = ONE ? `D.scribe Pricing: One Plan, $${FROM} a Month` : `D.scribe Pricing — AI Book Writing Plans Starting at $${FROM}`;
const SOCIAL_DESCRIPTION = ONE
  ? `One plan, $${FROM} a month, with ${INK_99} Ink: AI transcription, manuscript generation, and the full manuscript editor. Cancel anytime.`
  : "Starter, Pro, and Premium plans with AI transcription, manuscript generation, and full manuscript editor. Cancel anytime.";

export const metadata: Metadata = {
  title: META_TITLE,
  description: ONE
    ? `D.scribe is one plan: $${FROM}/month for ${INK_99} Ink, one Publisher-Ready book a month. AI transcription, voice-to-manuscript and PDF/DOCX export. Cancel anytime.`
    : `D.scribe plans start at $${FROM}/month. Every plan includes AI transcription, voice-to-manuscript generation, and PDF/DOCX export. Cancel anytime.`,
  alternates: {
    canonical: `${SITE_URL}/pricing`,
  },
  openGraph: {
    title: SOCIAL_TITLE,
    description: SOCIAL_DESCRIPTION,
    url: `${SITE_URL}/pricing`,
    siteName: "D.scribe",
    type: "website",
  },
  // og:image / twitter:image come from ./opengraph-image.tsx and ./twitter-image.tsx (HeyCatch item 7).
  twitter: {
    card: "summary_large_image",
    title: SOCIAL_TITLE,
    description: SOCIAL_DESCRIPTION,
  },
};

// Organization + WebSite come from the root layout. This page adds itself and
// the SoftwareApplication, whose offers are built from PLANS (the same numbers
// the cards render), so the structured data cannot drift from the page. It
// replaced a separate Product block on 2026-11-14 (SEO/GEO plan Phase 2).
const pageGraph = graph(
  webPageNode({
    path: "/pricing",
    name: ONE ? SOCIAL_TITLE : "D.scribe Pricing — AI Book Writing Plans",
    description: ONE
      ? "D.scribe pricing for AI-powered voice-to-manuscript book writing"
      : "Compare D.scribe plans for AI-powered voice-to-manuscript book writing",
    about: APP_ID,
  }),
  softwareApplicationNode(),
);

// Every tier includes the full toolkit — plans differ only on capacity (Ink),
// voice (Pro+), and value (Ink per dollar scales up with tier).
const TIERS_ALL = [
  {
    key: "starter" as Tier,
    name: "Starter",
    price: PLANS.starter.price,
    ink: PLANS.starter.ink,
    books: PLANS.starter.books,
    // Voice allotment powers the SPOKEN brainstorm — the AI interviewer talking
    // out loud while you answer by voice. Characters are its speech budget;
    // ~750 chars ≈ 1 minute of it talking, so the tiers advertise minutes.
    talk: null,
    tagline: "Test the waters. Write your first book.",
    badge: null,
    highlight: false,
  },
  {
    key: "pro" as Tier,
    name: "Pro",
    price: PLANS.pro.price,
    ink: PLANS.pro.ink,
    books: PLANS.pro.books,
    talk: { minutes: "≈30 min / month", chars: "20,000 voice characters" },
    tagline: "For the regular author who writes consistently.",
    badge: "Best Value",
    highlight: true,
  },
  {
    key: "premium" as Tier,
    name: "Premium",
    price: PLANS.premium.price,
    ink: PLANS.premium.ink,
    books: PLANS.premium.books,
    talk: { minutes: "≈80 min / month", chars: "60,000 voice characters" },
    tagline: "High-volume authors, coaches, and teams.",
    badge: null,
    highlight: false,
  },
];

// Plan 99: the one card. Voice is the premium tier's own allotment, unchanged.
const TIERS_ONE: typeof TIERS_ALL = [
  {
    key: PLAN_99_TIER,
    name: PLAN_99.name,
    price: PLAN_99.price,
    ink: PLAN_99.ink,
    books: PLAN_99.books,
    talk: { minutes: "≈80 min / month", chars: PLAN_99.voiceChars },
    tagline: "One Publisher-Ready book a month, start to finish.",
    badge: null,
    highlight: true,
  },
];

const TIERS = ONE ? TIERS_ONE : TIERS_ALL;

// All AI capabilities are included on every plan — shown once, not gated per tier.
const INCLUDED_FEATURES = [
  "AI transcription",
  "Voice profile",
  "Chapter generation",
  "AI coherence pass",
  "Enrichment quotes",
  "Priority generation",
  "PDF / DOCX export",
];

// Plan 99: what the plan does, in plain words (Kyle 2026-12-22, pricing fix 2).
const PLAN_LINES = [
  "Upload audio, video or a YouTube link",
  "Chapters drafted from your words, in your voice",
  "An AI editor's read and a final check on the whole book",
  "About 80 minutes a month talking with our AI interviewer",
  "You edit every line, then download PDF or Word",
];

const SANS = "var(--font-inter), var(--font-manrope), sans-serif";
/** The line under the headline when there is no founding price to explain. */
const PLAN_LINE = `One plan with ${INK_99} Ink a month, enough for one Publisher-Ready book.`;

function StartFreeLink() {
  return (
    <Link
      href="/login"
      style={{ display: "block", boxSizing: "border-box", width: "100%", textAlign: "center", padding: "12px 20px", borderRadius: 14, border: "1px solid rgba(230,193,139,0.55)", color: "#E6C18B", fontFamily: SANS, fontSize: 15, fontWeight: 600, lineHeight: "20px", textDecoration: "none" }}
    >
      Start free, no card
    </Link>
  );
}

/** The five questions that stop a card (Kyle 2026-12-22, pricing fix 3). Each answer shortens /legal/terms, /privacy or /refunds: change them together. */
function BeforeYouPay({ founding }: { founding: FoundingOffer | null }) {
  const items: { q: string; a: ReactNode }[] = [
    {
      q: "What happens if I cancel?",
      a: <>Your plan runs to the end of the month you paid for, then stops. Your books stay in your account and you can still download them. Partial months are not refunded{founding ? <FoundingGate>{`, and the $${founding.price} price ends`}</FoundingGate> : null}.</>,
    },
    { q: "Who owns the book?", a: "You keep everything you record and upload, and we claim no rights in your book." },
    { q: "Do you train AI on my sermons?", a: "No. We do not sell your content or use it to train AI models." },
    { q: "What does free get me?", a: "Your first chapter, no card. That covers up to 30 minutes of audio, written out and turned into one chapter. You also get 10 Ink to try the rest. Most people will need the plan to finish a book." },
    { q: "Is one month enough for a book?", a: "The plan covers one Publisher-Ready book of about 40,000 words a month. You can cancel after it." },
  ];
  return (
    <div style={{ maxWidth: 560, margin: "64px auto 0", textAlign: "center" }}>
      <h2 style={{ fontFamily: "var(--font-playfair), var(--font-lora), serif", fontSize: "clamp(26px, 3vw, 36px)", fontWeight: 400, fontStyle: "italic", color: "#F9F7F2", margin: "0 0 12px" }}>
        Before you pay
      </h2>
      {items.map((item) => (
        <div key={item.q} style={{ padding: "14px 0", borderTop: "1px solid rgba(249,247,242,0.1)" }}>
          <h3 style={{ fontFamily: SANS, fontSize: 16, fontWeight: 600, color: "#F9F7F2", margin: "0 0 6px" }}>{item.q}</h3>
          <p style={{ fontFamily: SANS, fontSize: 14.5, lineHeight: 1.55, color: "#C8C0B4", margin: 0 }}>{item.a}</p>
        </div>
      ))}
      <NotPaying>
        <div style={{ maxWidth: 400, margin: "8px auto 0" }}><StartFreeLink /></div>
      </NotPaying>
    </div>
  );
}

function bonusInkPct(ink: number, price: number): number {
  const base = TIERS_ALL[0].ink / TIERS_ALL[0].price; // Starter = baseline Ink-per-dollar
  return Math.round(((ink / price) / base - 1) * 100);
}

// Founding 100 (src/lib/founding.ts): read on the server, so the bar, the offer
// box and the card's founding price are all in the first paint. Off (the
// default until launch) = null, and the page renders exactly as it did before;
// foundingOfferForPage returns before touching the cache, so the page stays
// fully static.
export default async function PricingPage() {
  const founding = ONE ? await foundingOfferForPage() : null;
  return <PricingContent founding={founding} />;
}

function PricingContent({ founding }: { founding: FoundingOffer | null }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(pageGraph)} />
      <FoundingGate>
        <FoundingBar offer={founding} />
      </FoundingGate>
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "#2C2419",
        color: "#F9F7F2",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "fixed",
          top: "20%",
          left: "10%",
          width: "40vw",
          height: "40vw",
          background: "rgba(193,122,71,0.08)",
          borderRadius: "50%",
          filter: "blur(120px)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "fixed",
          bottom: "10%",
          right: "5%",
          width: "30vw",
          height: "30vw",
          background: "rgba(217,139,88,0.06)",
          borderRadius: "50%",
          filter: "blur(100px)",
          pointerEvents: "none",
        }}
      />

      <nav className="ds-touch-links"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          borderBottom: "1px solid rgba(249,247,242,0.08)",
          background: "rgba(44,36,25,0.9)",
          backdropFilter: "blur(12px)",
        }}
      >
        <div
          style={{
            maxWidth: 1200,
            margin: "0 auto",
            padding: "0 24px",
            height: 72,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Link
            href="/"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              textDecoration: "none",
            }}
          >
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                background: "#C17A47",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#fff",
                fontFamily: "var(--font-playfair), var(--font-lora), serif",
                fontSize: 20,
                paddingTop: 2,
              }}
            >
              D.
            </div>
            <span
              style={{
                fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                fontWeight: 600,
                fontSize: 18,
                color: "#F9F7F2",
              }}
            >
              scribe
            </span>
          </Link>

          <div className="ds-pubnav-desktop" style={{ display: "flex", alignItems: "center", gap: 32 }}>
            <Link
              href="/pricing"
              style={{
                fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                fontSize: 14,
                color: "#F9F7F2",
                textDecoration: "none",
                fontWeight: 600,
              }}
            >
              Pricing
            </Link>
          </div>

          <Link
            href="/login"
            style={{
              fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
              fontSize: 14,
              fontWeight: 600,
              color: "#F9F7F2",
              background: "#C17A47",
              padding: "10px 24px",
              borderRadius: 9999,
              textDecoration: "none",
            }}
          >
            Get Started
          </Link>
          <PublicMobileMenu />
        </div>
      </nav>

      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          padding: ONE ? "clamp(16px, 5vw, 80px) 24px 120px" : "80px 24px 120px",
          position: "relative",
          zIndex: 10,
        }}
      >
        <div style={{ textAlign: "center", marginBottom: 72 }}>
          <p
            style={{
              fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
              fontSize: 13,
              fontWeight: 600,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "#C17A47",
              marginBottom: ONE ? 6 : 16,
            }}
          >
            Pricing
          </p>
          <h1
            style={{
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              fontSize: "clamp(36px, 5vw, 60px)",
              fontWeight: 400,
              fontStyle: "italic",
              color: "#F9F7F2",
              lineHeight: 1.15,
              marginBottom: ONE ? 10 : 20,
            }}
          >
            {ONE ? <>Write your book.<br />{founding ? <FoundingGate fallback={`$${FROM} a month.`}>{`$${founding.price} a month.`}</FoundingGate> : `$${FROM} a month.`}</> : <>Write your book.<br />Pick the plan that fits.</>}
          </h1>
          {ONE ? (
            <div style={{ maxWidth: 420, margin: "0 auto" }}>
              <p style={{ fontFamily: SANS, fontSize: 16, lineHeight: 1.45, color: "#C8C0B4", margin: "0 0 12px" }}>
                {founding ? (
                  <FoundingGate fallback={PLAN_LINE}>
                    {`Founding price for the first ${founding.total} authors, instead of $${founding.regular}. It stays $${founding.price} for as long as you stay subscribed.`}
                  </FoundingGate>
                ) : PLAN_LINE}
              </p>
              {/* The phone cookie banner starts at y = 409 on a 393 x 660 screen: this button has to end above it. */}
              <NotPaying>
                <PlanButton tier={PLAN_99_TIER} highlight large startLabel={founding ? "Claim founding price" : undefined} />
                <p style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.5, color: "#C8C0B4", margin: "4px 0 0" }}>
                  Or <Link href="/login" style={{ color: "#E6C18B", textDecoration: "underline" }}>start free</Link>, no card.
                </p>
              </NotPaying>
              <p style={{ fontFamily: SANS, fontSize: 14, lineHeight: 1.7, color: "#A89F94", margin: "18px 0 0" }}>
                Cancel anytime. <Link href="/legal/refunds" style={{ color: "#C17A47", textDecoration: "underline" }}>Refund policy</Link>.{" "}
                Buying for someone else? <Link href="/gift" style={{ color: "#C17A47", textDecoration: "underline", whiteSpace: "nowrap" }}>Give it as a gift</Link>.
              </p>
            </div>
          ) : (
            <p
              style={{
                fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                fontSize: 18,
                color: "#A89F94",
                maxWidth: 520,
                margin: "0 auto",
                lineHeight: 1.7,
              }}
            >
              Every plan includes the full D.scribe toolkit — you just choose the
              monthly Ink that matches how much you write. Cancel anytime.{" "}
              <Link href="/legal/refunds" style={{ color: "#C17A47", textDecoration: "underline" }}>Refund policy</Link>.{" "}
              Buying for someone else?{" "}
              <Link href="/gift" style={{ color: "#C17A47", textDecoration: "underline" }}>Give it as a gift</Link>.
            </p>
          )}

          {/* HeyCatch item 5: price anchor against the traditional alternative */}
          <p
            style={{
              fontFamily: "var(--font-playfair), var(--font-lora), serif",
              fontStyle: "italic",
              fontSize: "clamp(17px, 2vw, 21px)",
              color: "#F9F7F2",
              maxWidth: 640,
              margin: "36px auto 0",
              lineHeight: 1.6,
              padding: "18px 24px",
              borderTop: "1px solid rgba(193,122,71,0.35)",
              borderBottom: "1px solid rgba(193,122,71,0.35)",
            }}
          >
            {/* One sourced figure, same as /about (src/lib/ghostwriter-cost.ts, Kyle 2026-11-14).
                The old unsourced "12–24 months" became "months", which the source supports. */}
            {GHOSTWRITER_COST_SENTENCE}, according to{" "}
            <a href={GHOSTWRITER_COST.url} rel="noopener" style={{ color: "#F9F7F2", textDecoration: "underline" }}>{GHOSTWRITER_COST.source}</a>,
            and the writing takes months.{" "}
            {ONE
              ? <span style={{ color: "#F0A878" }}>D.scribe is {founding ? <FoundingGate fallback={`$${FROM}`}>{`$${founding.price}`}</FoundingGate> : `$${FROM}`}/month and delivers your first draft in under an hour.</span>
              : <span style={{ color: "#F0A878" }}>D.scribe starts at ${FROM}/month and delivers your first draft in under an hour.</span>}
          </p>
        </div>

        {/* Founding 100 (src/lib/founding.ts): renders only while the offer is on with seats left. */}
        {ONE && founding ? <FoundingGate><FoundingBanner info={founding} /></FoundingGate> : null}

        <div
          className="pricing-tiers"
          style={{
            display: "grid",
            // One plan + the gift option side by side (Kyle 2026-12-12).
            gridTemplateColumns: ONE ? "repeat(2, minmax(0, 400px))" : "repeat(3, 1fr)",
            ...(ONE ? { justifyContent: "center" } : {}),
            gap: 24,
            alignItems: "start",
          }}
        >
          {TIERS.map((tier, i) => {
            // The founding price shows only on the $99 card, only while the offer is on.
            const f = ONE && founding && tier.key === PLAN_99_TIER ? founding : null;
            return (
            <div
              key={tier.name}
              style={{
                background: tier.highlight
                  ? "rgba(193,122,71,0.06)"
                  : "rgba(249,247,242,0.03)",
                border: tier.highlight
                  ? "1.5px solid rgba(193,122,71,0.5)"
                  : "1px solid rgba(249,247,242,0.1)",
                borderRadius: 20,
                padding: "36px 28px",
                position: "relative",
                transform: tier.highlight ? "translateY(-8px)" : "none",
              }}
            >
              {tier.badge && (
                <div
                  style={{
                    position: "absolute",
                    top: -13,
                    left: "50%",
                    transform: "translateX(-50%)",
                    background: "#C17A47",
                    color: "#fff",
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "3px 14px",
                    borderRadius: 20,
                    fontFamily: "var(--font-manrope), sans-serif",
                    letterSpacing: "0.04em",
                    whiteSpace: "nowrap",
                  }}
                >
                  {tier.badge}
                </div>
              )}

              <div
                style={{
                  fontFamily: "var(--font-manrope), sans-serif",
                  fontSize: 14,
                  fontWeight: 700,
                  color: tier.highlight ? "#C17A47" : "#A89F94",
                  letterSpacing: "0.04em",
                  marginBottom: 12,
                }}
              >
                {tier.name}
                {f ? (
                  <FoundingGate>
                    <span
                      style={{
                        marginLeft: 8,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background: "rgba(193,122,71,0.18)",
                        color: "#E8A06A",
                        fontSize: "0.8em",
                        letterSpacing: "0.06em",
                      }}
                    >
                      FOUNDING PRICE
                    </span>
                  </FoundingGate>
                ) : null}
              </div>

              <div
                style={{
                  fontFamily: "var(--font-manrope), sans-serif",
                  fontSize: 48,
                  fontWeight: 800,
                  color: "#F9F7F2",
                  lineHeight: 1,
                  marginBottom: 4,
                }}
              >
                <PlanPrice price={tier.price} founding={f} />
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 500,
                    color: "#A89F94",
                  }}
                >
                  /mo
                </span>
              </div>

              <div
                style={{
                  ...(ONE
                    ? { fontFamily: SANS, fontSize: 15, lineHeight: 1.4, color: "#F9F7F2" }
                    : { fontFamily: "var(--font-geist-mono), monospace", fontSize: 13, color: "#A89F94" }),
                  marginBottom: 6,
                  marginTop: 8,
                }}
              >
                {ONE ? "One book a month, up to about 40,000 words" : <>{tier.ink.toLocaleString()} Ink &middot; {tier.books}</>}
              </div>
              {ONE ? (
                <div style={{ height: 14 }} />
              ) : bonusInkPct(tier.ink, tier.price) > 0 ? (
                <div
                  style={{
                    display: "inline-block",
                    background: "#C17A47",
                    color: "#fff",
                    fontFamily: "var(--font-manrope), sans-serif",
                    fontSize: 14,
                    fontWeight: 800,
                    letterSpacing: "0.04em",
                    padding: "7px 14px",
                    borderRadius: 8,
                    margin: "10px 0 14px",
                  }}
                >
                  +{bonusInkPct(tier.ink, tier.price)}% MORE INK PER DOLLAR
                </div>
              ) : (
                <div
                  style={{
                    fontFamily: "var(--font-manrope), sans-serif",
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#7A7358",
                    margin: "12px 0 16px",
                  }}
                >
                  Base Ink rate
                </div>
              )}

              {ONE ? (
                <ul style={{ listStyle: "none", margin: "0 0 22px", padding: "18px 0 0", borderTop: "1px solid rgba(249,247,242,0.08)" }}>
                  {PLAN_LINES.map((line) => (
                    <li key={line} style={{ display: "flex", gap: 10, marginBottom: 10, fontFamily: SANS, fontSize: 14.5, lineHeight: 1.4, color: "#C8C0B4" }}>
                      <span aria-hidden="true" style={{ color: "#C17A47", fontWeight: 700 }}>✓</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <>
                <div style={{ display: "flex", alignItems: "flex-start", gap: 9, marginBottom: 20 }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={tier.talk ? "#F0A878" : "#5C5249"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginTop: 2, flexShrink: 0 }}>
                    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" y1="19" x2="12" y2="23" />
                  </svg>
                  <div>
                    <div
                      style={{
                        fontFamily: "var(--font-manrope), sans-serif",
                        fontSize: 13,
                        fontWeight: 700,
                        color: tier.talk ? "#F0A878" : "#7A7358",
                      }}
                    >
                      {tier.talk ? "Talk it out with your ghostwriter" : "Speak or type your answers"}
                    </div>
                    <div
                      style={{
                        fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                        fontSize: 12,
                        color: "#A89F94",
                        marginTop: 2,
                        lineHeight: 1.5,
                      }}
                    >
                      {tier.talk
                        ? `${tier.talk.minutes} of spoken AI brainstorming (${tier.talk.chars})`
                        : "Use the mic in the studio on any plan. T.H.E.O reading his replies back to you unlocks on Pro and Premium."}
                    </div>
                  </div>
                </div>

                <p
                  style={{
                    fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                    fontSize: 14,
                    color: "#C8C0B4",
                    lineHeight: 1.6,
                    margin: "0 0 24px",
                    minHeight: 44,
                  }}
                >
                  {tier.tagline}
                </p>

                <div
                  style={{
                    height: 1,
                    background: "rgba(249,247,242,0.08)",
                    marginBottom: 20,
                  }}
                />

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                    fontSize: 13,
                    color: "#A89F94",
                    marginBottom: 32,
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#C17A47" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  Full D.scribe toolkit included
                </div>
                </>
              )}

              {/* Plan-aware: checkout for new customers, an in-place switch for
                  subscribers (a second checkout would open a second subscription). */}
              <PlanButton tier={tier.key} highlight={tier.highlight} large={ONE} startLabel={f ? "Claim founding price" : undefined} />
              {ONE ? <Plan99Note /> : null}

              {/* HeyCatch item 5: payment trust marks under every tier CTA */}
              <div
                aria-label="Secure checkout by Stripe. Apple Pay accepted."
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 14,
                  marginTop: 14,
                  fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                  fontSize: 11.5,
                  color: "#7A7358",
                  letterSpacing: "0.02em",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="11" width="18" height="11" rx="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  Secure checkout by <strong style={{ color: "#A89F94", fontWeight: 600 }}>Stripe</strong>
                </span>
                <span aria-hidden="true" style={{ width: 1, height: 12, background: "rgba(249,247,242,0.15)" }} />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "#A89F94", fontWeight: 600 }}>
                  <svg width="11" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
                  </svg>
                  Pay
                </span>
              </div>
              {ONE ? (
                <NotPaying>
                  <p style={{ fontFamily: SANS, fontSize: 13, lineHeight: 1.45, color: "#C8C0B4", textAlign: "center", margin: "12px 0" }}>
                    You sign in first, then pay on Stripe. Cancel any time in Settings.
                  </p>
                  <StartFreeLink />
                </NotPaying>
              ) : null}
            </div>
            );
          })}
          {ONE ? <GiftPlanCard /> : null}
        </div>

        {!ONE ? (
          <div style={{ maxWidth: 400, margin: "32px auto 0" }}>
            <GiftPlanCard />
          </div>
        ) : null}

        {/* Subscribers only: cancel here, or step into Stripe for card details. */}
        <PlanFooter />

        <p style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 13, color: "#7A7358", marginTop: 28, textAlign: "center" }}>
          Need a little more? One-time Ink and voice refills, from $20 — they never expire.
        </p>

        <CreatorCodeBox />

        {/* Everything included — shown once, not gated per tier */}
        <div style={{ maxWidth: 760, margin: "56px auto 0", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-manrope), sans-serif", fontSize: 13, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#C17A47", marginBottom: 20 }}>
            {ONE ? "The plan includes" : "Every plan includes"}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "12px 24px" }}>
            {/* Nothing in the code gives one plan faster generation, so the one-plan page does not claim it. */}
            {INCLUDED_FEATURES.filter((f) => !ONE || f !== "Priority generation").map((f) => (
              <span key={f} style={{ display: "inline-flex", alignItems: "center", gap: 8, fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 14, color: "#C8C0B4" }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#C17A47" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                {f}
              </span>
            ))}
          </div>
          <p style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 13, color: "#7A7358", marginTop: 20 }}>
            {ONE
              ? `Voice playback (text-to-speech) is included: ${PLAN_99.voiceMinutes} a month.`
              : <>Voice playback (text-to-speech) is available on Pro &amp; Premium.</>}
          </p>
        </div>

        {ONE ? <BeforeYouPay founding={founding} /> : (
          <div style={{ textAlign: "center", marginTop: 48 }}>
            <p
              style={{
                fontFamily: "var(--font-inter), var(--font-manrope), sans-serif",
                fontSize: 14,
                color: "#7A7358",
              }}
            >
              All plans include a 10 Ink free trial &middot; No payment required to start
            </p>
          </div>
        )}

        {/* How Ink Works */}
        <div style={{ maxWidth: 720, margin: "96px auto 0", borderTop: "1px solid rgba(249,247,242,0.08)", paddingTop: 72 }}>
          <h2 style={{ fontFamily: "var(--font-playfair), var(--font-lora), serif", fontSize: "clamp(24px, 3vw, 36px)", fontWeight: 400, fontStyle: "italic", color: "#F9F7F2", textAlign: "center", marginBottom: 40 }}>
            How Ink works
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
            {[
              {
                title: "Ink is your generation budget",
                body: "Every action that calls the AI — transcription, chapter generation, enrichment passes, coherence rewrites — costs Ink. Think of it like tokens on a prepaid meter. You can see exactly how much each action will cost before you run it.",
              },
              ONE
                ? {
                    title: `One Publisher-Ready book ≈ ${INK_PER_PUBLISHER_READY_BOOK.toLocaleString("en-US")} Ink`,
                    body: `A 40,000-word book taken all the way through Publisher-Ready (drafted, read by an AI editor, your answers to the editor's questions worked in, then a final check) runs roughly ${INK_PER_PUBLISHER_READY_BOOK.toLocaleString("en-US")} Ink. The plan's ${INK_99} Ink covers one of those a month, with the rest going to that month's interview sessions with T.H.E.O. A quick draft without the editor pass uses far less, so the same Ink stretches across several drafts. Need more in a month? Add a one-time refill.`,
                  }
                : plansV2()
                ? {
                    title: `One Publisher-Ready book ≈ ${INK_PER_PUBLISHER_READY_BOOK.toLocaleString("en-US")} Ink`,
                    body: `A 40,000-word book taken all the way through Publisher-Ready (drafted, read by an editor, your answers to the editor's questions worked in, then a final check) runs roughly ${INK_PER_PUBLISHER_READY_BOOK.toLocaleString("en-US")} Ink. Starter (${PLANS.starter.ink.toLocaleString("en-US")} Ink) covers one of those a month, Pro (${PLANS.pro.ink.toLocaleString("en-US")}) two, and Premium (${PLANS.premium.ink.toLocaleString("en-US")}) five. A quick draft without the editor pass uses far less, so the same Ink stretches across several drafts.`,
                  }
                : {
                    title: "One book ≈ 200 Ink",
                    body: "A standard 40,000-word book runs roughly 200 Ink end to end, including the interview sessions with T.H.E.O that draw it out of you. The Starter plan (300 Ink) covers about a book and a half each month. Pro (660 Ink) handles about 3. Premium (1,500 Ink) covers about 7, built for high-volume authors, coaches, or teams producing content consistently. Shorter books and fewer interview sessions use less.",
                  },
              {
                title: "No surprise overages",
                body: "D.scribe shows you an Ink estimate before every major action. If you're running low, you'll see a warning — you'll never hit a wall mid-chapter without knowing it's coming.",
              },
            ].map((item) => (
              <div key={item.title} style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#C17A47", marginTop: 8, flexShrink: 0 }} />
                <div>
                  <p style={{ fontFamily: "var(--font-manrope), sans-serif", fontSize: 15, fontWeight: 700, color: "#F9F7F2", marginBottom: 6 }}>{item.title}</p>
                  <p style={{ fontFamily: "var(--font-inter), var(--font-manrope), sans-serif", fontSize: 14, color: "#A89F94", lineHeight: 1.75, margin: 0 }}>{item.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
