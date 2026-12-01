"use client";

import type { ReactNode } from "react";
import { usePlanTier } from "@/components/pricing/PlanButton";
import { showFoundingFor } from "@/lib/founding-offer";

// Renders its children (the Founding bar / offer box) only for visitors the
// offer is for: logged out, free, or not yet known. A paying subscriber never
// sees Founding copy on the pricing page.
export default function FoundingGate({ children }: { children: ReactNode }) {
  const plan = usePlanTier();
  return showFoundingFor(plan.tier, plan.loaded) ? <>{children}</> : null;
}
