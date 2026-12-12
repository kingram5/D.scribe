import type { GiftRow } from "@/lib/gift-codes";
import { SITE_URL } from "@/lib/site";
import { GIFT_BOOKS, GIFT_DAYS, formatGiftCode, giftRedeemUrl, giftShareText } from "@/lib/gift-rules";
import { GiftCardActions } from "@/components/gift/GiftCardActions";

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-inter), var(--font-manrope), sans-serif";

type CardGift = Pick<GiftRow, "code" | "status" | "to_name" | "from_name" | "message">;

/** The giver's view of a paid gift: headline, the printable card, and ways to pass it on. */
export function GiftReady({ gift }: { gift: CardGift }) {
  const code = formatGiftCode(gift.code);
  const link = giftRedeemUrl(SITE_URL, gift.code);
  const share = giftShareText({ code: gift.code, siteUrl: SITE_URL, toName: gift.to_name, fromName: gift.from_name, message: gift.message });
  const redeemed = gift.status === "redeemed";

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .gift-card, .gift-card * { visibility: visible !important; }
          .gift-card { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none !important; }
        }
      `}</style>
      <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(32px, 5vw, 46px)", lineHeight: 1.1, margin: "48px 0 0" }}>
        {redeemed ? "Your gift has been claimed." : "Your gift is ready."}
      </h1>
      <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: "#C8C0B4", marginTop: 14 }}>
        {redeemed
          ? "The person you gave it to has already added it to their account."
          : "Pass the code on however you like: print the card, text it, or email it. Keep this page. Lose the code? Write to kyle@d-scribe.app with the email you paid with."}
      </p>

      <div
        className="gift-card"
        style={{
          marginTop: 32,
          background: "#F9F7F2",
          color: "#2C2419",
          borderRadius: 18,
          padding: "36px 32px",
          boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
        }}
      >
        <p style={{ fontFamily: serif, fontStyle: "italic", fontSize: 20, margin: 0 }}>
          <span style={{ color: "#C17A47" }}>D.</span> scribe
        </p>
        <p style={{ fontFamily: serif, fontSize: 30, lineHeight: 1.2, margin: "24px 0 0" }}>
          {gift.to_name ? `${gift.to_name}, your book starts here.` : "Your book starts here."}
        </p>
        {gift.message && (
          <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, margin: "16px 0 0", whiteSpace: "pre-wrap" }}>{gift.message}</p>
        )}
        {gift.from_name && <p style={{ fontFamily: sans, fontSize: 15, margin: "12px 0 0", color: "#5C5345" }}>From {gift.from_name}</p>}
        <p style={{ fontFamily: sans, fontSize: 14, lineHeight: 1.6, margin: "24px 0 0", color: "#5C5345" }}>
          {GIFT_DAYS} days of D.scribe Premium, enough for {GIFT_BOOKS}. Talk it out, and D.scribe turns it into a
          written book. The {GIFT_DAYS} days start when you redeem.
        </p>
        <p style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 26, letterSpacing: "0.08em", margin: "24px 0 0" }}>{code}</p>
        <p style={{ fontFamily: sans, fontSize: 14, margin: "8px 0 0", color: "#5C5345", wordBreak: "break-all" }}>Redeem at {SITE_URL.replace("https://www.", "")}/redeem</p>
      </div>

      {!redeemed && <GiftCardActions code={code} link={link} share={share} />}
    </>
  );
}
