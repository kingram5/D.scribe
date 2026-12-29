import { describe, expect, it } from "vitest";
import { planPriceFrom } from "@/hooks/usePlanPrice";

describe("the price in the out-of-Ink pop-up", () => {
  const offer = { on: true, price: 49, regular: 99 };
  it("is what checkout charges while the founding offer is on", () => {
    expect(planPriceFrom(offer, "free")).toEqual({ price: 49, regular: 99 });
  });
  it("goes back to $99 by itself when the offer is off, unreadable, or not for this plan", () => {
    for (const args of [[{ on: false }, "free"], [null, "free"], [offer, "starter"], [offer, "pro"]] as const) {
      expect(planPriceFrom(args[0], args[1])).toEqual({ price: 99, regular: null });
    }
  });
});
