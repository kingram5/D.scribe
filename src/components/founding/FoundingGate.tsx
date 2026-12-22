"use client";

import type { ReactNode } from "react";
import { usePlanTier } from "@/components/pricing/PlanButton";
import { showFoundingFor } from "@/lib/founding-offer";

// Renders its children (the Founding bar / offer box) except for Starter and Pro
// subscribers, who would be switched at $99 (see showFoundingFor). Premium keeps
// it: Founding members are premium. fallback: what those subscribers see instead.
export default function FoundingGate({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const plan = usePlanTier();
  return showFoundingFor(plan.tier, plan.loaded) ? <>{children}</> : <>{fallback}</>;
}
