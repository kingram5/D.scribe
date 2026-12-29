import { NextResponse } from "next/server";

/**
 * Kept entries (chapters.kept, migration 039) are writing the author finished
 * before they came here. Every route that writes or rewrites chapter text asks
 * this first, before Ink and before any model call. The database refuses too.
 */
export const KEPT_MESSAGE = "This piece is kept exactly as you wrote it. You can edit it yourself on the Final Draft step.";

export const isKept = (c: { kept?: boolean | null } | null | undefined): boolean => c?.kept === true;

/** The refusal to send back, or null when the chapter may be written. */
export function refuseKept(chapter: { kept?: boolean | null } | null | undefined): NextResponse | null {
  return isKept(chapter) ? NextResponse.json({ error: KEPT_MESSAGE, code: "kept_entry" }, { status: 409 }) : null;
}
