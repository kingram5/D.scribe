"use client";

import { useState, useCallback } from "react";
import type { InkWallReason } from "@/components/ui/InkUpgradeModal";

/**
 * Hook to intercept 402 "out_of_ink" responses and trigger upgrade modal.
 * Wrap any fetch call with guardedFetch to auto-detect Ink depletion.
 */
export function useInkGuard() {
  const [showUpgrade, setShown] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<InkWallReason>("ink");

  // Opened by hand means plain out of Ink; guardedFetch sets its own reason.
  const setShowUpgrade = useCallback((show: boolean) => {
    if (show) setUpgradeReason("ink");
    setShown(show);
  }, []);

  const guardedFetch = useCallback(async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await fetch(input, init);
    if (res.status === 402) {
      const body = await res.clone().json().catch(() => ({}));
      if (body.error === "out_of_ink") {
        setUpgradeReason(body.code === "free_limit" ? "free_limit" : "ink");
        setShown(true);
        return res;
      }
    }
    return res;
  }, []);

  return {
    showUpgrade,
    upgradeReason,
    setShowUpgrade,
    guardedFetch,
  };
}
