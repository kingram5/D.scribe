import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { ensureBalance } from "@/lib/ink";
import { logger } from "@/lib/logger";
import { redeemGift } from "@/lib/gift-codes";
import { normalizeGiftCode } from "@/lib/gift-rules";

// Redeem a gift code (Kyle 2026-12-12). Signed-in only. The claim and the grant
// happen in one SQL transaction (redeem_gift_code, migration 034); the grant
// lands in the never-expiring extra buckets and never changes the plan.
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
    const result = await redeemGift(code, user.id);
    if (result.outcome === "redeemed" || result.outcome === "already_yours") {
      if (result.outcome === "redeemed") {
        logger.info("Gift redeemed", { route: "/api/gift/redeem", meta: { user_id: user.id } });
      }
      return NextResponse.json({
        ok: true,
        already: result.outcome === "already_yours",
        ink: result.ink,
        tts_chars: result.ttsChars,
      });
    }
    const m = MESSAGES[result.outcome] ?? MESSAGES.not_found;
    return NextResponse.json({ error: m.error }, { status: m.status });
  } catch (err) {
    logger.error("Gift redeem failed", { route: "/api/gift/redeem", meta: { user_id: user.id }, error: err });
    return NextResponse.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
}
