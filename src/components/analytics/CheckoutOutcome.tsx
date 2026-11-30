"use client";

import { useEffect } from "react";
import { isSubscriptionPlan, trackSubscriptionStarted } from "@/lib/heycatch";
import { trackAdPurchase } from "@/lib/ad-events";

/**
 * HeyCatch subscription_started (2026-09-10) + ad-platform Purchase (2026-11-30).
 *
 * Stripe Checkout sends the browser back to
 * `/dashboard?upgraded=true&plan=<tier>&session_id=<cs_...>` only after the
 * subscription is paid (src/app/api/stripe/checkout/route.ts), so the outcome and
 * the plan are known client-side without touching the webhook or the Ink ledger.
 * Fires once per landing, then strips the params from the URL so a reload or a
 * bookmark does not replay it. Reads window.location directly (no useSearchParams,
 * so no Suspense boundary is needed in the layout). Mounted in src/app/(main)/layout.tsx.
 *
 * HeyCatch fires exactly as before. The ad Purchase waits for the server to confirm
 * the session is paid and belongs to this user, then sends the amount actually
 * charged (promo codes change it) with the session id as the de-duplication id.
 * Any lookup failure simply skips the ad event.
 */
export function CheckoutOutcome() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("upgraded") !== "true") return;
    const plan = url.searchParams.get("plan");
    const sessionId = url.searchParams.get("session_id");
    if (isSubscriptionPlan(plan)) trackSubscriptionStarted(plan);
    url.searchParams.delete("upgraded");
    url.searchParams.delete("plan");
    url.searchParams.delete("session_id");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);

    if (!isSubscriptionPlan(plan) || !sessionId) return;
    (async () => {
      try {
        const res = await fetch(`/api/stripe/checkout-value?session_id=${encodeURIComponent(sessionId)}`);
        if (!res.ok) return;
        const data = (await res.json()) as { value?: unknown; currency?: unknown };
        if (typeof data.value !== "number" || typeof data.currency !== "string") return;
        await trackAdPurchase({ sessionId, plan, value: data.value, currency: data.currency });
      } catch {
        /* never block the dashboard on analytics */
      }
    })();
  }, []);

  return null;
}
