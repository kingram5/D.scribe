/**
 * Chapter version history (shared by the API routes and the editor panel).
 *
 * Every generation and every save inserts a NEW chapter_contents row, so the
 * rows for one chapter ARE its history; the newest version is the one the
 * editor shows. This module only names versions in plain words and decides,
 * on the client, when a restore must wait. Nothing here talks to the database.
 */

export interface VersionSummary {
  version: number;
  created_at: string;
  word_count: number;
  label: string;
}

export interface VersionDetail extends VersionSummary {
  content: string;
}

export const FALLBACK_LABEL = "Saved version";

const PR_STEP_LABELS: Record<string, string> = {
  draft: "First draft",
  revise: "Revised",
  final: "Final check",
};

/**
 * Plain-words name for a version, from the generation_params its writer stored.
 * Matches on the deciding key rather than the exact shape: /api/voice-match
 * merges a `scores` key into whichever row it scores, so any row can carry it.
 *
 * Writers (all INSERT a new row):
 * - restore                        {restored_from: N}
 * - PATCH chapter-content          {manual_edit: true}
 * - Publisher-Ready pipeline       {pipeline: "publisher_ready", step, model?}
 *   (only draft, revise and final write text; the editor read writes none)
 * - /api/coherence                 {coherence_pass: true}
 * - /api/generate foreword branch  {creative_freedom, type: "foreword"}
 * - /api/generate chapter branch   {creative_freedom, audience, target_words, include_enrichments?}
 */
export function versionLabel(params: unknown): string {
  if (!params || typeof params !== "object" || Array.isArray(params)) return FALLBACK_LABEL;
  const p = params as Record<string, unknown>;

  const restored = p.restored_from;
  if (typeof restored === "number" && Number.isInteger(restored) && restored > 0) {
    return `Restored from version ${restored}`;
  }
  if (p.manual_edit === true) return "Your edit";
  if (p.pipeline === "publisher_ready") {
    return (typeof p.step === "string" && PR_STEP_LABELS[p.step]) || FALLBACK_LABEL;
  }
  if (p.coherence_pass === true) return "Polish pass";
  if (p.type === "foreword") return "Foreword written";
  if (p.rewrite === true) return "Rewritten";
  if ("creative_freedom" in p || "audience" in p || "target_words" in p) return "Generated";
  return FALLBACK_LABEL;
}

/** A version number from a URL segment or a JSON body; null when it isn't one. */
export function parseVersion(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && /^\d{1,9}$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return Number.isInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
}

/**
 * Whether the editor holds unsaved text worth offering to save before a
 * restore. An emptied page has nothing to keep (and a save of empty text is
 * refused), so it must not trap the author behind "Save my edits first".
 */
export function hasKeepableEdits(saved: boolean, content: string): boolean {
  return !saved && content.trim().length > 0;
}

/**
 * Client-side gate for the Restore button. The server re-checks what it can see
 * (generation, Publisher-Ready step), but a rewrite, a Magic Edit or a save in
 * flight only exist in this tab, so the editor must hold them here.
 */
export function restoreBlockedReason(state: {
  saving: boolean;
  rewriting: boolean;
  magicEditing: boolean;
  revisionRunning: boolean;
}): string | null {
  if (state.revisionRunning) return "Your final draft is still being written. Restore once it finishes.";
  if (state.rewriting) return "A rewrite is still running on this chapter. Restore once it finishes.";
  if (state.magicEditing) return "A Magic Edit is still working. Restore once it finishes.";
  if (state.saving) return "Your edits are still saving. One moment.";
  return null;
}
