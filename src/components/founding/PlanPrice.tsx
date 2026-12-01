"use client";

import { usePlanTier } from "@/components/pricing/PlanButton";
import { showFoundingFor, type FoundingOffer } from "@/lib/founding-offer";

// The big price on a pricing card. With a live Founding offer it shows $49 with
// the regular price struck through, except for a visitor who already pays
// (they get the normal price, no Founding wording).
export default function PlanPrice({ price, founding }: { price: number; founding: FoundingOffer | null }) {
  const plan = usePlanTier();
  const f = founding && showFoundingFor(plan.tier, plan.loaded) ? founding : null;
  return f ? (
    <>
      <span
        style={{
          fontSize: "0.42em",
          color: "#A89F94",
          textDecoration: "line-through",
          marginRight: 10,
          verticalAlign: "middle",
        }}
      >
        <span className="sr-only">Regular price </span>
        ${f.regular}
      </span>
      <span className="sr-only">Founding price </span>
      ${f.price}
    </>
  ) : (
    <>${price}</>
  );
}
