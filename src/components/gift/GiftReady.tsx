import type { GiftRow } from "@/lib/gift-codes";
import type { GiftDeliveryView } from "@/lib/gift-delivery";
import { SITE_URL } from "@/lib/site";
import { formatGiftCode, giftRedeemUrl, giftShareText } from "@/lib/gift-rules";
import { giftCardFileName } from "@/lib/gift-card/fit";
import { GiftGive } from "@/components/gift/GiftGive";

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-manrope), var(--font-inter), sans-serif";

type CardGift = Pick<GiftRow, "code" | "status" | "to_name" | "from_name" | "message">;

export type GiftEmailInfo = { enabled: boolean; delivery: GiftDeliveryView | null; buyerEmail: string | null; copyComing: boolean };

/**
 * The giver's view of a paid gift: the A5 card picture and the ways to pass it on
 * (Kyle tg 17195). sessionId null = the preview-only sample (nothing real behind it).
 */
export function GiftReady({ gift, sessionId, email }: { gift: CardGift; sessionId: string | null; email: GiftEmailInfo }) {
  const code = formatGiftCode(gift.code);
  const link = giftRedeemUrl(SITE_URL, gift.code);
  const share = giftShareText({ code: gift.code, siteUrl: SITE_URL, toName: gift.to_name, fromName: gift.from_name, message: gift.message });
  const redeemed = gift.status === "redeemed";
  const key = sessionId ? `session=${encodeURIComponent(sessionId)}` : "sample=1";
  const cardSrc = `/api/gift/card?${key}`;
  const printHref = sessionId ? `/gift/print?session_id=${encodeURIComponent(sessionId)}` : "/gift/print?sample=1";
  const title = redeemed ? "Your gift has been claimed." : gift.to_name ? `${gift.to_name}\u2019s gift is ready` : "Your gift is ready";

  return (
    <>
      <h1 style={{ fontFamily: serif, fontWeight: 400, fontSize: "clamp(32px, 7vw, 44px)", lineHeight: 1.1, margin: "28px 0 0", overflowWrap: "anywhere" }}>{title}</h1>
      <p style={{ fontFamily: sans, fontSize: 17, lineHeight: 1.55, color: "#5C5345", margin: "10px 0 0" }}>
        {redeemed
          ? "The person you gave it to has already added it to their account."
          : email.enabled && email.copyComing
            ? "Paid. A copy of the card is on its way to your email too."
            : "Paid. Keep this page: it\u2019s your way back to the code. Lose it? Write to kyle@d-scribe.app with the email you paid with."}
      </p>

      {redeemed ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private, per-gift picture
        <img src={cardSrc} alt="Your gift card" width={1200} height={1500} style={{ display: "block", width: "100%", maxWidth: 400, height: "auto", margin: "28px auto 0", borderRadius: 16 }} />
      ) : (
        <GiftGive
          sessionId={sessionId}
          code={code}
          link={link}
          share={share}
          cardSrc={cardSrc}
          printHref={printHref}
          fileName={giftCardFileName(gift.to_name)}
          toName={gift.to_name}
          fromName={gift.from_name}
          emailEnabled={email.enabled}
          buyerEmail={email.buyerEmail}
          initialDelivery={email.delivery}
        />
      )}

      {!redeemed && (
        <div style={{ marginTop: 32, border: "1px solid rgba(44,36,25,0.14)", borderRadius: 16, padding: "20px 22px" }}>
          <h2 style={{ fontFamily: serif, fontWeight: 400, fontSize: 24, lineHeight: 1.25, margin: 0 }}>Make the first one happen</h2>
          <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.55, color: "#5C5345", margin: "8px 0 0" }}>
            Sit with them for the first conversation. Open the gift together and let T.H.E.O. ask the first question.
          </p>
          <p style={{ fontFamily: sans, fontSize: 15, lineHeight: 1.55, color: "#5C5345", margin: "10px 0 0" }}>
            Tip: if you email it, send them a quick text so they know to look for it.
          </p>
        </div>
      )}
    </>
  );
}
