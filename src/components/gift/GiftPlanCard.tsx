import Link from "next/link";
import { GIFT_BOOKS, GIFT_DAYS, GIFT_INK, GIFT_ON_PROMO, GIFT_PRICE_CENTS, GIFT_PROMO_LABEL, GIFT_REGULAR_PRICE_CENTS, GIFT_VOICE } from "@/lib/gift-rules";

const sans = "var(--font-inter), var(--font-manrope), sans-serif";

const LINES = [
  `${GIFT_DAYS} days of Premium: ${GIFT_INK.toLocaleString("en-US")} Ink, enough for ${GIFT_BOOKS}`,
  `${GIFT_VOICE.charAt(0).toUpperCase()}${GIFT_VOICE.slice(1)} of voice`,
  "Starts when they redeem, no card needed",
  "Code and printable card right after checkout",
];

/** The gift option on /pricing: sits beside the plan card and sends buyers to /gift. */
export default function GiftPlanCard() {
  return (
    <div
      id="gift"
      style={{
        background: "rgba(249,247,242,0.03)",
        border: "1px solid rgba(249,247,242,0.1)",
        borderRadius: 20,
        padding: "36px 28px",
        position: "relative",
      }}
    >
      <div style={{ fontFamily: "var(--font-manrope), sans-serif", fontSize: 14, fontWeight: 700, color: "#A89F94", letterSpacing: "0.04em", marginBottom: 12 }}>
        Give it as a gift
        {GIFT_ON_PROMO && (
          <span style={{ marginLeft: 10, padding: "3px 10px", borderRadius: 999, background: "rgba(193,122,71,0.18)", color: "#E6C18B", fontSize: 12, letterSpacing: "0.02em", whiteSpace: "nowrap" }}>
            {GIFT_PROMO_LABEL}
          </span>
        )}
      </div>
      <div style={{ fontFamily: "var(--font-manrope), sans-serif", fontSize: 48, fontWeight: 800, color: "#F9F7F2", lineHeight: 1, marginBottom: 4 }}>
        ${GIFT_PRICE_CENTS / 100}
        {GIFT_ON_PROMO && (
          <s style={{ fontSize: 22, fontWeight: 600, color: "#7A7358", marginLeft: 10 }}>
            ${GIFT_REGULAR_PRICE_CENTS / 100}
          </s>
        )}
        <span style={{ fontSize: 16, fontWeight: 500, color: "#A89F94" }}> one time</span>
      </div>
      <p style={{ fontFamily: sans, fontSize: 14, color: "#A89F94", lineHeight: 1.6, margin: "14px 0 22px" }}>
        For the parent with the stories or the pastor with the sermons. They redeem a code and start talking. Nothing renews unless they choose to.
      </p>
      <ul style={{ listStyle: "none", padding: 0, margin: "0 0 28px", display: "flex", flexDirection: "column", gap: 10 }}>
        {LINES.map((line) => (
          <li key={line} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontFamily: sans, fontSize: 14, color: "#C8C0B4", lineHeight: 1.5 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#C17A47" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 4 }} aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            {line}
          </li>
        ))}
      </ul>
      <Link
        href="/gift"
        style={{
          display: "block",
          textAlign: "center",
          padding: "14px 0",
          borderRadius: 12,
          border: "1px solid rgba(193,122,71,0.6)",
          color: "#F9F7F2",
          fontFamily: "var(--font-manrope), sans-serif",
          fontSize: 15,
          fontWeight: 700,
          textDecoration: "none",
        }}
      >
        Buy it as a gift
      </Link>
      <p style={{ fontFamily: sans, fontSize: 12, color: "#7A7358", textAlign: "center", margin: "12px 0 0" }}>
        No account needed to buy.
      </p>
    </div>
  );
}
