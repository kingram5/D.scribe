"use client";

import type { ReactNode } from "react";
import { usePlanTier } from "@/components/pricing/PlanButton";
import { showFoundingFor } from "@/lib/founding-offer";

// Renders its children (the Founding bar / offer box) except for Starter and Pro
// subscribers, who would be switched at $99 (see showFoundingFor). Premium keeps
// it: Founding members are premium.
export default function FoundingGate({ children }: { children: ReactNode }) {
  const plan = usePlanTier();
  return showFoundingFor(plan.tier, plan.loaded) ? <>{children}</> : null;
}
