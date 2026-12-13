"use client";

import { useEffect } from "react";
import { trackAdPurchase, type ConfirmedPurchase } from "@/lib/ad-events";

// Sends the confirmed gift purchase to the ad platforms once (trackAdPurchase
// keeps a once-per-session key and waits for marketing consent). Renders nothing.
export function GiftPurchaseEvent({ purchase }: { purchase: ConfirmedPurchase }) {
  useEffect(() => {
    void trackAdPurchase(purchase).catch(() => false);
  }, [purchase]);
  return null;
}
