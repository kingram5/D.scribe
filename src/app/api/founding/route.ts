import { NextResponse } from "next/server";
import { foundingOfferFrom, foundingStatus } from "@/lib/founding";
import { plan99 } from "@/lib/tiers";

// Public seat count for the Founding 100 offer (src/lib/founding.ts).
// Never exposes the promotion code id; only the numbers the page prints.
// The pages themselves render the offer server-side; this stays for anything
// that needs a fresh count in the browser.
export const dynamic = "force-dynamic";

export async function GET() {
  const offer = plan99() ? foundingOfferFrom(await foundingStatus()) : null;
  const body = offer ? { on: true, ...offer } : { on: false };
  return NextResponse.json(body, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
