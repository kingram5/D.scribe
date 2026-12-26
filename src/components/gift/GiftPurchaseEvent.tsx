"use client";

import { useEffect } from "react";
import { trackGiftPurchase, type ConfirmedPurchase } from "@/lib/ad-events";

// Sends the confirmed gift purchase to the ad platforms once (trackGiftPurchase
// keeps a once-per-session key and waits for marketing consent). Renders nothing.
export function GiftPurchaseEvent({ purchase }: { purchase: ConfirmedPurchase }) {
  useEffect(() => {
    void trackGiftPurchase(purchase).catch(() => false);
  }, [purchase]);
  return null;
}
