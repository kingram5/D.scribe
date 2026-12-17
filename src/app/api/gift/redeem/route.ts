import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { ensureBalance } from "@/lib/ink";
import { logger } from "@/lib/logger";
import { redeemGiftForUser } from "@/lib/gift-redeem";
import { normalizeGiftCode } from "@/lib/gift-rules";

// Redeem a gift code (Kyle 2026-12-12): 30 days of Premium, no card. Signed-in
// only. The code is claimed in SQL first (claim_gift_code, migration 034), then
// src/lib/gift-redeem.ts starts the Stripe trial, extends one, or credits a
// paying subscriber's next bill.
export const dynamic = "force-dynamic";

const MESSAGES: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: "We couldn't find that code. Check it and try again." },
  used: { status: 409, error: "That code has already been used." },
  unpaid: { status: 409, error: "That gift's payment hasn't gone through yet. Try again in a few minutes." },
  void: { status: 410, error: "That gift was refunded, so the code no longer works." },
};

export async function POST(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;

  // Codes are 60 bits, so guessing is hopeless; this just stops a script trying.
  const limit = await checkRateLimit(user.id, "gift-redeem", 10, 15 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many tries. Please wait a few minutes and try again." }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const code = normalizeGiftCode((body as { code?: unknown }).code);
  if (!code) {
    return NextResponse.json({ error: "That doesn't look like a gift code. It's 12 letters and numbers, like ABCD-1234-EFGH." }, { status: 400 });
  }

  try {
    await ensureBalance(user.id);
    const result = await redeemGiftForUser(code, { id: user.id, email: user.email });
    if (result.ok) {
      if (!result.already) {
        logger.info("Gift redeemed", { route: "/api/gift/redeem", meta: { user_id: user.id, kind: result.landing.kind } });
      }
      return NextResponse.json({
        ok: true,
        already: result.already,
        kind: result.landing.kind,
        premium_until: result.landing.premiumUntil,
        // true = their trial renews at the Founding price once they add a card.
        founding: result.landing.founding ?? false,
      });
    }
    const m = MESSAGES[result.outcome] ?? MESSAGES.not_found;
    return NextResponse.json({ error: m.error }, { status: m.status });
  } catch (err) {
    logger.error("Gift redeem failed", { route: "/api/gift/redeem", meta: { user_id: user.id }, error: err });
    return NextResponse.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
}
