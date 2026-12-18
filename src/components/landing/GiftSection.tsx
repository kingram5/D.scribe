import Link from "next/link";
import { GIFT_BOOKS, GIFT_DAYS, GIFT_ON_PROMO, GIFT_PRICE_CENTS, GIFT_PROMO_LABEL, GIFT_REGULAR_PRICE_CENTS } from "@/lib/gift-rules";

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-inter), var(--font-manrope), sans-serif";

/** Landing-page gift band (Kyle 2026-12-12): points givers at /gift. */
export default function GiftSection() {
  return (
    <section id="gift" style={{ padding: "96px 24px 24px" }}>
      <div
        style={{
          maxWidth: 1000,
          margin: "0 auto",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 40,
          padding: "48px 40px",
          borderRadius: 24,
          border: "1px solid rgba(193,122,71,0.35)",
          background: "linear-gradient(135deg, rgba(193,122,71,0.10), rgba(249,247,242,0.02))",
        }}
      >
        <div style={{ flex: "1 1 380px", minWidth: 0 }}>
          <p style={{ fontFamily: sans, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "#C17A47", margin: "0 0 14px" }}>
            Give it as a gift
          </p>
          <h2 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(28px, 4vw, 44px)", lineHeight: 1.15, color: "#F9F7F2", margin: 0 }}>
            Know someone with a book in them?
          </h2>
          <p style={{ fontFamily: sans, fontSize: 17, lineHeight: 1.7, color: "#A89F94", margin: "16px 0 0", maxWidth: 520 }}>
            The parent with the stories, the pastor with the sermons. Give them {GIFT_DAYS} days of Premium for ${GIFT_PRICE_CENTS / 100}{GIFT_ON_PROMO ? ` (${GIFT_PROMO_LABEL.toLowerCase()}, regularly $${GIFT_REGULAR_PRICE_CENTS / 100})` : ""},
            enough for {GIFT_BOOKS}. They redeem a code, talk it out, and D.scribe writes it down. No card needed, and nothing renews
            unless they choose to.
          </p>
        </div>
        <div style={{ flex: "0 1 260px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          <Link href="/gift" className="lv2-cta">
            Give it as a gift
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </Link>
          <span style={{ fontFamily: sans, fontSize: 13, color: "#7A7358" }}>Code and printable card right after checkout.</span>
        </div>
      </div>
    </section>
  );
}
