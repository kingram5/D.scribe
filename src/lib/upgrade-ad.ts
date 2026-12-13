// Ad events for the /upgrade/<tier> hand-off (BMO 2026-12-01).
//
// The page hard-redirects to Stripe, so an event sent the slow way (waits for
// consent up to 120 s, polls tags every 250 ms) usually loses the race. This
// starts the QUICK versions at page load, in parallel with the checkout-session
// fetch, and the page awaits the returned promise just before it redirects.
// The wait is capped at REDIRECT_AD_BUDGET_MS counted from the start (so it
// overlaps the fetch), and is zero when marketing consent is not granted.
// Nothing here throws or rejects: analytics must never block checkout.

import type { User } from "@supabase/supabase-js";
import { trackAdCheckoutStartQuick, trackAdSignupOnce } from "@/lib/ad-events";
import { GIFT_AD_PLAN } from "@/lib/gift-ad";

export const REDIRECT_AD_BUDGET_MS = 1_000;

export function startUpgradeAdEvents(
  tier: string,
  getUser: () => Promise<User | null>,
  budgetMs: number = REDIRECT_AD_BUDGET_MS,
): Promise<void> {
  const work = Promise.all([
    trackAdCheckoutStartQuick(tier).catch(() => false),
    (async () => {
      try {
        const user = await getUser();
        // mark: false: the jump to Stripe can cut this send off, so the dashboard
        // must still re-send (same event id) when the buyer comes back.
        return user ? await trackAdSignupOnce(user, { quick: true, mark: false }) : false;
      } catch {
        return false;
      }
    })(),
  ]).then(() => undefined, () => undefined);

  return withinBudget(work, budgetMs);
}

// Gift checkout (BMO 2026-12-12): gift buyers check out as guests, so only the
// checkout start is sent (no sign-up). Same budget and same never-throws rule.
export function startGiftCheckoutAdEvent(budgetMs: number = REDIRECT_AD_BUDGET_MS): Promise<void> {
  const work = trackAdCheckoutStartQuick(GIFT_AD_PLAN).then(() => undefined, () => undefined);
  return withinBudget(work, budgetMs);
}

function withinBudget(work: Promise<void>, budgetMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, budgetMs);
    void work.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
