import { timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { runGiftReminders } from "@/lib/gift-reminders";
import { logger } from "@/lib/logger";

// Daily pass over gift trials (Kyle 2026-12-16): emails 7 and 2 days before a
// gifted month ends. Called by Vercel Cron (vercel.json), which sends
// "Authorization: Bearer $CRON_SECRET". No CRON_SECRET = refuses everyone.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await runGiftReminders());
  } catch (err) {
    logger.error("Gift reminders run failed", { route: "gift-reminders", error: err });
    return NextResponse.json({ error: "Run failed" }, { status: 500 });
  }
}
