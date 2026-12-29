"use client";

import { useEffect, useState } from "react";
import { showFoundingFor } from "@/lib/founding-offer";
import { PLAN_99, plan99 } from "@/lib/tiers";

/** What the $99 plan costs this person right now, or null while finding out. */
export interface PlanPrice {
  price: number;
  /** The regular price to strike through, set only while the founding price applies. */
  regular: number | null;
}

const REGULAR: PlanPrice = { price: PLAN_99.price, regular: null };

/** The price from what /api/founding and /api/ink returned. Anything missing or off = the regular price. */
export function planPriceFrom(offer: { on?: boolean; price?: number; regular?: number } | null, tier: string | null | undefined): PlanPrice {
  const founding = offer?.on === true && Number(offer.price) > 0 && showFoundingFor(tier, true);
  return founding ? { price: Number(offer.price), regular: Number(offer.regular) || PLAN_99.price } : REGULAR;
}

/**
 * Reads the live Founding offer, the same one checkout applies, so the pop-up
 * and the checkout page always agree and it goes back to the regular price by
 * itself the moment the offer is switched off or full.
 */
export function usePlanPrice(): PlanPrice | null {
  const [price, setPrice] = useState<PlanPrice | null>(plan99() ? null : REGULAR);
  useEffect(() => {
    if (!plan99()) return;
    let live = true;
    const json = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    void Promise.all([json("/api/founding"), json("/api/ink?history=false")]).then(([offer, ink]) => {
      if (live) setPrice(planPriceFrom(offer, ink?.tier));
    });
    return () => { live = false; };
  }, []);
  return price;
}
