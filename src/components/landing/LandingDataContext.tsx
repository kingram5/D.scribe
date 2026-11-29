"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { FoundingOffer } from "@/lib/founding-offer";

/**
 * Server-fetched facts the landing page needs (founder headshot, live usage
 * count). The landing page itself is a client route component, and Next.js
 * type-checks page components against PageProps, so custom props are not an
 * option. The server page wraps it in this provider instead; the /landing-v2
 * route renders without the provider and gets the empty defaults.
 */
export type LandingData = {
  /**
   * Live count of books generated (projects with at least one generated
   * chapter), read from Supabase at render time. null when the query failed or
   * the environment has no Supabase credentials (local builds).
   */
  booksGenerated: number | null;
  /**
   * The live Founding 100 offer (src/lib/founding.ts), or null/absent while it
   * is off. Public numbers only; never the Stripe promotion code id.
   */
  founding?: FoundingOffer | null;
};

export const EMPTY_LANDING_DATA: LandingData = {
  booksGenerated: null,
};

const LandingDataContext = createContext<LandingData>(EMPTY_LANDING_DATA);

export function LandingDataProvider({ value, children }: { value: LandingData; children: ReactNode }) {
  return <LandingDataContext.Provider value={value}>{children}</LandingDataContext.Provider>;
}

export function useLandingData(): LandingData {
  return useContext(LandingDataContext);
}
