/**
 * Server-side half of version history: is something writing to this chapter
 * right now? A restore that lands under a running step gets buried by the
 * step's own save a moment later (or makes that save collide and fail), so the
 * restore route refuses while one of these signals is live.
 *
 * What the database can see:
 * - Legacy generation and the Publisher-Ready draft set chapters.status to
 *   "generating" at start and clear it at the end.
 * - Publisher-Ready editor read / revise / final check set no chapter status.
 *   The only trace is the project's live pr_runs row in that step with no
 *   pr_chapter_passes row yet for this chapter. That cannot tell "running"
 *   from "queued next" or "stalled", so both read as busy.
 * Both signals stick if a function is killed mid-run, so each only counts
 * while it is recent; every step is capped at 300 s and bumps its timestamp
 * when it starts.
 *
 * What it cannot see: a rewrite or Magic Edit (the text streams to the
 * browser and comes back as an ordinary save), a coherence pass (synchronous,
 * no state), or an unsaved editor in another tab. The editor guards the first
 * two in its own tab; the rest are reported gaps.
 */

import type { createServerClient } from "@/lib/supabase";

type Db = ReturnType<typeof createServerClient>;

/** A step runs at most 300 s (maxDuration); one more minute of slack. */
export const BUSY_WINDOW_MS = 6 * 60 * 1000;

const STEP_FOR_RUN_STATUS: Record<string, { step: string; label: string }> = {
  drafting: { step: "draft", label: "writing the first draft" },
  editing: { step: "edit", label: "giving the editor's read" },
  revising: { step: "revise", label: "revising" },
  checking: { step: "final", label: "running the final check" },
};

/** True while a timestamp is younger than the window. Unreadable = busy (fail closed). */
export function isRecent(timestamp: string | null | undefined, now: number, windowMs = BUSY_WINDOW_MS): boolean {
  const age = now - Date.parse(String(timestamp ?? ""));
  return !(age >= windowMs);
}

export interface ChapterForGuard {
  id: string;
  project_id: string;
  chapter_number: number;
  status: string | null;
  updated_at: string | null;
}

/**
 * The plain reason a restore must wait, or null when nothing is writing.
 * Reads only; never changes a row.
 */
export async function chapterBusyReason(
  db: Db,
  userId: string,
  chapter: ChapterForGuard,
  now = Date.now(),
): Promise<string | null> {
  if (chapter.status === "generating" && isRecent(chapter.updated_at, now)) {
    return "This chapter is being written right now. Restore once it finishes.";
  }

  // Publisher-Ready only works numbered chapters; the foreword (0) is never in a run.
  if (chapter.chapter_number <= 0) return null;

  const { data: run } = await db
    .from("pr_runs")
    .select("id, status, updated_at")
    .eq("project_id", chapter.project_id)
    .eq("user_id", userId)
    .not("status", "in", "(done,cancelled)")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const stage = run ? STEP_FOR_RUN_STATUS[run.status as string] : undefined;
  if (!run || !stage || !isRecent(run.updated_at as string, now)) return null;

  const { data: pass } = await db
    .from("pr_chapter_passes")
    .select("id")
    .eq("run_id", run.id)
    .eq("chapter_id", chapter.id)
    .eq("step", stage.step)
    .maybeSingle();
  if (pass) return null;

  return `Publisher-Ready is ${stage.label} for this book and hasn't finished this chapter yet. Restore once it's done.`;
}
