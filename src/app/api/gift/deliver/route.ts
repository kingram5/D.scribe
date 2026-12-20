import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/client-ip";
import { resendEnabled } from "@/lib/resend";
import { GIFT_SESSION_SHAPE } from "@/lib/gift-rules";
import { cancelGiftDelivery, deliverGift, type DeliveryResult } from "@/lib/gift-delivery";

// "Email it for me" on the giver's gift page (BMO 2026-12-20, Kyle tg 17182-17195).
// The Stripe Checkout session id is the key, exactly as on the thanks page: only
// Stripe and the giver have it. Off entirely (404) until RESEND_API_KEY is set.
//   { session_id, action: "send", email, at: ISO | null, tz }  send now / schedule / move / switch address
//   { session_id, action: "cancel" }                           cancel a scheduled send
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!resendEnabled()) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const limit = await checkRateLimit(`ip:${clientIp(req)}`, "gift-deliver", 20, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Too many tries. Please wait a few minutes and try again." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as { session_id?: unknown; action?: unknown; email?: unknown; at?: unknown; tz?: unknown };
  const sessionId = typeof body.session_id === "string" ? body.session_id : "";
  if (!GIFT_SESSION_SHAPE.test(sessionId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    const result =
      body.action === "cancel"
        ? await cancelGiftDelivery(sessionId)
        : body.action === "send"
          ? await deliverGift(sessionId, { email: body.email, at: body.at, tz: body.tz })
          : ({ ok: false, status: 400, error: "Unknown action" } satisfies DeliveryResult as DeliveryResult);
    if (!result.ok) return NextResponse.json({ error: result.error, delivery: result.delivery ?? null }, { status: result.status });
    return NextResponse.json({ delivery: result.delivery });
  } catch (err) {
    logger.error("Gift delivery request failed", { route: "/api/gift/deliver", error: err });
    return NextResponse.json({ error: "Something went wrong. Try again in a minute." }, { status: 500 });
  }
}
