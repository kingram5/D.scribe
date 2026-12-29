import { createServerClient } from "@/lib/supabase";
import type { ClaudeUsage } from "@/lib/claude-lite";
import { logger } from "@/lib/logger";

/**
 * Server side of migration 037: the free account's one analysis and two quote
 * searches, and the daily dollar ceilings. The rules and the numbers live in
 * the database (free_uses, ink_meter_settings); this only asks.
 */

type RpcError = { code?: string; message?: string } | null;

/** True when the database has not had migration 037 yet. */
function notMigrated(error: RpcError): boolean {
  return error?.code === "PGRST202" || /Could not find the function/i.test(error?.message ?? "");
}

/**
 * Call a 037 function. Missing function = the site is ahead of its database:
 * log it and carry on as before 037, rather than stopping every writer. Any
 * other failure throws, so a limit that cannot be checked never waves work through.
 */
async function capRpc<T>(name: string, args: Record<string, unknown>, fallback: T): Promise<T> {
  const { data, error } = await createServerClient().rpc(name, args);
  if (!error) return data as T;
  if (notMigrated(error)) {
    logger.error("Ink caps are off: migration 037 has not been run", { meta: { rpc: name } });
    return fallback;
  }
  throw new Error(`${name} failed: ${error.message}`);
}

export type DailyScope = "user" | "site";

/** Which daily ceiling is full, or null when there is room. */
export async function dailyCeilingHit(userId: string): Promise<DailyScope | null> {
  type Row = { out_allowed: boolean; out_scope: DailyScope | null; out_user_usd: number; out_site_usd: number };
  const open: Row = { out_allowed: true, out_scope: null, out_user_usd: 0, out_site_usd: 0 };
  const data = await capRpc<Row | Row[]>("check_daily_spend", { p_user_id: userId }, open);
  const row = Array.isArray(data) ? data[0] : data;
  if (typeof row?.out_allowed !== "boolean") throw new Error("check_daily_spend returned no row");
  if (row.out_allowed) return null;
  const scope = row.out_scope ?? "user";
  // The site ceiling stops every customer, so it has to be impossible to miss.
  logger.error(scope === "site" ? "SITE daily spend ceiling reached: AI features are paused for everyone" : "Account daily spend ceiling reached", {
    userId,
    meta: { scope, userUsd: row.out_user_usd, siteUsd: row.out_site_usd },
  });
  return scope;
}

export type AnalysisStep = "chunk" | "voice" | "mind_map";

/** ok = run it · skip = already read, no vendor call · limit = this would be a second analysis. */
export async function claimFreeAnalysis(
  userId: string, projectId: string, step: AnalysisStep, ref = "", recordedAt?: string | null
): Promise<"ok" | "skip" | "limit"> {
  const out = await capRpc<string>("claim_free_analysis", {
    p_user_id: userId, p_project_id: projectId, p_step: step, p_ref: ref, p_recorded_at: recordedAt ?? null,
  }, "ok");
  if (out !== "ok" && out !== "skip" && out !== "limit") throw new Error("claim_free_analysis returned no answer");
  return out;
}

/**
 * Close a claimed step. ok=false hands the try back (the vendor call never
 * happened). Best effort: the work is already done, so a bookkeeping failure is
 * logged and not shown to the writer.
 */
export async function finishFreeAnalysis(userId: string, step: AnalysisStep, ref: string, ok: boolean): Promise<void> {
  try {
    await capRpc("finish_free_analysis", { p_user_id: userId, p_step: step, p_ref: ref, p_ok: ok }, null);
  } catch (error) {
    logger.error("finish_free_analysis failed", { userId, error, meta: { step, ok } });
  }
}

/** Take one of a free account's quote searches. False = both are used. Always true on a plan or with a pack. */
export async function claimFreeQuote(userId: string): Promise<boolean> {
  return (await capRpc<boolean>("claim_free_quote", { p_user_id: userId }, true)) === true;
}

/** The search failed before it found anything: give it back. */
export async function releaseFreeQuote(userId: string): Promise<void> {
  try {
    await capRpc("release_free_quote", { p_user_id: userId }, null);
  } catch (error) {
    logger.error("release_free_quote failed", { userId, error });
  }
}

/** An unreadable reply is never charged to the writer, but we paid for it: log it so the daily ceilings count it. */
export async function logUnbilledInk(
  userId: string, projectId: string | null, operation: string, model: "fast" | "quality", usage: ClaudeUsage
): Promise<void> {
  try {
    await capRpc("log_unbilled_ink", {
      p_user_id: userId, p_project_id: projectId, p_operation: operation,
      p_model: model === "fast" ? "haiku" : "sonnet",
      p_input_tokens: usage.input_tokens, p_output_tokens: usage.output_tokens,
    }, null);
  } catch (error) {
    logger.error("log_unbilled_ink failed", { userId, error, meta: { operation } });
  }
}
