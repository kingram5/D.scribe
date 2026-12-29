import { after, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import type { ClaudeUsage } from "@/lib/claude-lite";
import { emailHashesFor } from "@/lib/email-hashes";
import { releaseInkReservation, reserveInk, settleInkReservation, type InkOperation } from "@/lib/ink";
import { logUnbilledInk } from "@/lib/ink-caps";
import { inkDenied } from "@/lib/ink-denied";
import { logger } from "@/lib/logger";

/**
 * Server side of migration 038: a new account's first chapter is on us. The
 * rules, the numbers and the once-only live in the database. Anything that goes
 * wrong here means "not covered", never "free": the wallet path runs instead.
 */

export type FreeStep = "read" | "voice" | "outline" | "chapter";

/** Ask the database. Any failure is logged and reads as null, which every caller takes as "not covered". */
async function ask(name: string, userId: string, args: Record<string, unknown>): Promise<unknown> {
  try {
    const { data, error } = await createServerClient().rpc(name, { p_user_id: userId, ...args });
    if (!error) return data;
    const missing = error.code === "PGRST202" || /Could not find the function/i.test(error.message ?? "");
    logger.error(missing ? "Free first chapter is off: migration 038 has not been run" : `${name} failed`, { userId, error, meta: { rpc: name } });
  } catch (error) {
    logger.error(`${name} failed`, { userId, error });
  }
  return null;
}

export interface FreeChapterStatus {
  on: boolean;
  minutesLeft: number;
  chapterLeft: boolean;
}

const OFF: FreeChapterStatus = { on: false, minutesLeft: 0, chapterLeft: false };

export async function freeChapterStatus(userId: string): Promise<FreeChapterStatus> {
  const data = await ask("free_chapter_status", userId, { p_email_hashes: await emailHashesFor(userId) });
  const row = Array.isArray(data) ? data[0] : null;
  return row ? { on: row.out_on === true, minutesLeft: Number(row.out_minutes_left) || 0, chapterLeft: row.out_chapter_left === true } : OFF;
}

/**
 * The longest prompt each step may send on us, in tokens. With the route's own
 * output limit this is what keeps a run inside the amount migration 038 holds
 * for it (read 4, voice 3, outline 30 for two calls, chapter 24 Ink).
 */
const MOST_INPUT: Record<FreeStep, number> = { read: 18_000, voice: 18_000, outline: 8_000, chapter: 36_000 };

/** Three bytes a token is on the high side for English and right for scripts without spaces. */
export const fitsOnUs = (step: FreeStep, prompt: string) => Buffer.byteLength(prompt) / 3 <= MOST_INPUT[step];

/** yes = run it on us, then call finishFreeStep · busy = already running elsewhere · no = use the wallet. */
export async function claimFreeStep(userId: string, step: FreeStep, ref: string, prompt: string): Promise<"yes" | "busy" | "no"> {
  if (!fitsOnUs(step, prompt)) {
    logger.warn("Too long for the free first chapter, using the wallet", { userId, meta: { step, bytes: Buffer.byteLength(prompt) } });
    return "no";
  }
  const data = await ask("claim_free_chapter_step", userId, { p_step: step, p_ref: ref, p_email_hashes: await emailHashesFor(userId) });
  return data === "yes" || data === "busy" ? data : "no";
}

/**
 * Close a covered step. done = it worked · failed = we paid, it did not work ·
 * unused = the vendor was never reached. Never throws: if it is lost, the step
 * stays held and counts as used at its dearest, so the spend stays bounded.
 */
export function finishFreeStep(
  userId: string, step: FreeStep, ref: string, outcome: "done" | "failed" | "unused",
  cost?: { projectId: string | null; operation: InkOperation; model: "fast" | "quality"; usage: ClaudeUsage }
): Promise<void> {
  const closing = ask("finish_free_chapter_step", userId, {
    p_step: step, p_ref: ref, p_outcome: outcome,
    p_project_id: cost?.projectId ?? null, p_operation: cost?.operation ?? step,
    p_model: cost?.model === "fast" ? "haiku" : "sonnet",
    p_input_tokens: cost?.usage.input_tokens ?? 0, p_output_tokens: cost?.usage.output_tokens ?? 0,
  }).then(() => undefined);
  // Keep the function alive until it lands, as recordInkUsage does.
  try { after(() => closing); } catch { /* not inside a request */ }
  return closing;
}

/** Cover what is left of the free minutes for a finished recording. Returns the minutes covered. */
export async function coverFreeAudio(userId: string, uploadId: string, projectId: string, minutes: number, inkPerMinute: number): Promise<number> {
  const data = await ask("cover_free_chapter_audio", userId, {
    p_ref: uploadId, p_project_id: projectId, p_minutes: minutes,
    p_ink_per_minute: inkPerMinute, p_email_hashes: await emailHashesFor(userId),
  });
  return Math.min(minutes, Math.max(0, Number(data) || 0));
}

/** The same step is already running, most likely in another tab. */
export function alreadyRunning(message: string): NextResponse {
  return NextResponse.json({ error: message, message, code: "already_running" }, { status: 409 });
}

/** Who pays for one run: the free first chapter, or a hold on the wallet. */
export interface RunCover {
  onUs: boolean;
  /** The vendor was never reached. */
  release(): Promise<void>;
  /** It worked. Throws only when the wallet could not be charged. */
  settle(projectId: string, usage: ClaudeUsage): Promise<void>;
  /** We paid for a reply that could not be used. Never charged to the writer. */
  unreadable(projectId: string, usage: ClaudeUsage): Promise<void>;
}

/** Covered if it can be, else reserveInk() as before. A response = the answer to send back. */
export async function coverOrReserve(userId: string, step: FreeStep, ref: string, prompt: string, operation: InkOperation, model: "fast" | "quality"): Promise<RunCover | NextResponse> {
  const claim = await claimFreeStep(userId, step, ref, prompt);
  if (claim === "busy") return alreadyRunning("This is already running in another tab. Give it a minute.");
  if (claim === "yes") {
    const cost = (projectId: string, usage: ClaudeUsage) => ({ projectId, operation, model, usage });
    return {
      onUs: true,
      release: () => finishFreeStep(userId, step, ref, "unused"),
      settle: (projectId, usage) => finishFreeStep(userId, step, ref, "done", cost(projectId, usage)),
      unreadable: (projectId, usage) => finishFreeStep(userId, step, ref, "failed", cost(projectId, usage)),
    };
  }
  const check = await reserveInk(userId, operation);
  if (!check.allowed || !check.reservationId) return inkDenied(check);
  const hold = check.reservationId;
  return {
    onUs: false,
    release: () => releaseInkReservation(hold),
    settle: async (projectId, usage) => { await settleInkReservation(hold, projectId, operation, model, usage); },
    unreadable: async (projectId, usage) => {
      await releaseInkReservation(hold);
      await logUnbilledInk(userId, projectId, operation, model, usage);
    },
  };
}
