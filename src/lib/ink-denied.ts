import { NextResponse } from "next/server";
import type { InkCheck } from "@/lib/ink";

export const FREE_ANALYSIS_USED = "Your free account includes one analysis, and it's been used. Upgrade or add Ink to run another.";
export const FREE_QUOTES_USED = "Your free account includes two quote searches, and both have been used. Upgrade or add Ink to keep searching.";

/**
 * The one answer every AI route gives when checkInk() or reserveInk() says no.
 *
 * Out of Ink is a 402, which opens the upgrade pop-up. A daily ceiling is NOT:
 * paying more would not lift it, so it is a 503 whose `error` is the sentence
 * itself (most screens print `error` as is). Not a 429 either: the analysis
 * page answers those by waiting and trying again.
 */
export function inkDenied(check: Pick<InkCheck, "reason" | "code">): NextResponse {
  if (check.code === "daily_limit") {
    return NextResponse.json({ error: check.reason, message: check.reason, code: "daily_limit" }, { status: 503 });
  }
  return NextResponse.json({ error: "out_of_ink", message: check.reason }, { status: 402 });
}

/** A free account has used its analysis or its quote searches: the upgrade pop-up, with words that match. */
export function freeLimitReached(message: string): NextResponse {
  return NextResponse.json({ error: "out_of_ink", message, code: "free_limit" }, { status: 402 });
}
