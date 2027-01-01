import type { createServerClient } from "@/lib/supabase";
import { checkRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import { StepError } from "./pipeline";

/**
 * One paid pass per run + chapter + step.
 *
 * Closing the page does not stop a step: the server finishes it and bills it.
 * Before this, coming back and pressing Start bought the same chapter again
 * (1/1/2027: two chapters read four times each, one read kept). A repeat now
 * waits for the pass already going and gets its saved result, unbilled.
 */

type Db = ReturnType<typeof createServerClient>;
export interface StepKey { runId: string; chapterId: string; step: string }

/** Just past the route's 300s limit, so a claim never lapses under live work. */
export const CLAIM_MS = 310_000;
const POLL_MS = 3_000;
const WAIT_MS = 270_000;

const route = (k: StepKey) => `pr-claim:${k.chapterId}:${k.step}`;
/** checkRateLimit stores `${first argument}:${route}`. */
const claimKey = (k: StepKey) => `${k.runId}:${route(k)}`;

/** The saved result of a finished pass, or null when the work still has to be done. */
export async function finishedStep(db: Db, k: StepKey): Promise<Record<string, unknown> | null> {
  const { data: pass, error } = await db.from("pr_chapter_passes").select("version_out, scores")
    .eq("run_id", k.runId).eq("chapter_id", k.chapterId).eq("step", k.step).maybeSingle();
  if (error) throw error;
  if (!pass) return null;
  if (k.step === "draft") {
    // A chapter sent back to its outline needs a new draft, whatever the old pass says.
    const { data: chapter, error: chErr } = await db.from("chapters").select("status").eq("id", k.chapterId).single();
    if (chErr) throw chErr;
    if (chapter?.status !== "generated" && chapter?.status !== "edited") return null;
  }
  const scores = (pass.scores ?? {}) as Record<string, unknown>;
  return {
    reused: true,
    version: pass.version_out,
    ...(k.step === "edit" ? { scores, summary: scores.summary } : {}),
    ...(k.step === "final" ? { applied: scores.edits_applied ?? 0, rejected: scores.edits_rejected ?? 0 } : {}),
  };
}

/** True for exactly one caller until the claim is released or lapses. */
export async function claimStep(k: StepKey): Promise<boolean> {
  return (await checkRateLimit(k.runId, route(k), 1, CLAIM_MS)).allowed;
}

/** Call once the pass is saved or has failed, so a retry can start straight away. */
export async function releaseStep(db: Db, k: StepKey): Promise<void> {
  const { error } = await db.from("rate_limit_counters").delete().eq("key", claimKey(k));
  // Left behind, the claim lapses by itself; the finished work must still be reported.
  if (error) logger.error(`Step claim not released: ${error.message}`, { route: "/api/publisher-ready/step" });
}

/** Wait for the pass someone else is running, then hand back its saved result. */
export async function waitForStep(
  db: Db,
  k: StepKey,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<Record<string, unknown>> {
  for (let waited = 0; waited < WAIT_MS; waited += POLL_MS) {
    // Claim first, pass second: the pass is saved before the claim is released.
    const { data: claim, error } = await db.from("rate_limit_counters").select("window_expires").eq("key", claimKey(k)).maybeSingle();
    if (error) throw error;
    const done = await finishedStep(db, k);
    if (done) return done;
    if (!claim || new Date(claim.window_expires as string).getTime() <= Date.now()) {
      throw new StepError("This chapter stopped partway. Press the button to try it again.", 409);
    }
    await sleep(POLL_MS);
  }
  throw new StepError("This chapter is still being worked on. Give it a minute, then reload the page.", 409);
}
