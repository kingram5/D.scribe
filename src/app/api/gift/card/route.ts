import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { SITE_URL } from "@/lib/site";
import { giftForSession } from "@/lib/gift-codes";
import { GIFT_SESSION_SHAPE } from "@/lib/gift-rules";
import { giftCardFileName } from "@/lib/gift-card/fit";
import { GIFT_CARD_VARIANTS, renderGiftCard, type GiftCardVariant } from "@/lib/gift-card/render";
import { SAMPLE_GIFT, giftSampleAllowed } from "@/lib/gift-card/sample";

// The gift card picture for the giver (BMO 2026-12-20). The picture shows the
// code, so it is served only to whoever holds the gift's Stripe Checkout session
// id, the same key the thanks page uses. Read-only: one database lookup, no
// Stripe call. A gift that isn't paid (or was refunded) gets a 404.
//   ?session=cs_...            the card (share, save, email)
//   &variant=cover|plate       the two halves of the printed card
//   &download=1                save as a file instead of showing it
//   ?sample=1                  a made-up gift, Vercel previews and local dev only
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHOWABLE = new Set(["paid", "redeemed"]);

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const session = params.get("session") ?? "";
  const variant = (params.get("variant") ?? "card") as GiftCardVariant;
  const sample = params.get("sample") === "1" && giftSampleAllowed();
  if ((!sample && !GIFT_SESSION_SHAPE.test(session)) || !GIFT_CARD_VARIANTS.includes(variant)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const gift = sample ? SAMPLE_GIFT : await giftForSession(session);
    if (!gift || !SHOWABLE.has(gift.status)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const name = giftCardFileName(gift.to_name);
    const file = variant === "card" ? name : name.replace(/-gift-card\.png$/, `-gift-card-${variant}.png`);
    return await renderGiftCard(
      { code: gift.code, toName: gift.to_name, fromName: gift.from_name, message: gift.message, siteUrl: SITE_URL },
      variant,
      {
        "Cache-Control": "private, max-age=600",
        "Content-Disposition": `${params.get("download") === "1" ? "attachment" : "inline"}; filename="${file}"`,
        "X-Robots-Tag": "noindex",
        "Referrer-Policy": "no-referrer",
      },
    );
  } catch (err) {
    logger.error("Gift card picture failed", { route: "/api/gift/card", error: err });
    return NextResponse.json({ error: "Could not draw the card" }, { status: 500 });
  }
}
