import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase";
import { giftEndingFor } from "@/lib/gift-reminders";
import { logger } from "@/lib/logger";

// The in-app "your gift month ends soon" banner (Kyle 2026-12-16): shown in the
// last 7 days of a gift trial with no card on file. Anything else, or any
// error, = nothing to show; a banner must never break the dashboard.
export const dynamic = "force-dynamic";

export async function GET() {
  const { user, error } = await requireAuth();
  if (error) return error;
  try {
    const { data } = await createServerClient()
      .from("ink_balances")
      .select("stripe_subscription_id")
      .eq("user_id", user.id)
      .maybeSingle();
    const ending = await giftEndingFor((data?.stripe_subscription_id as string | null) ?? null);
    return NextResponse.json({ ending });
  } catch (err) {
    logger.warn("Gift status lookup failed", { route: "gift-status", meta: { user_id: user.id }, error: err });
    return NextResponse.json({ ending: null });
  }
}
