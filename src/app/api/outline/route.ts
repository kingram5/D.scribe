import { loadAnalysisGuidance } from "@/lib/analysis-moments-server";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { askClaudeWithUsage, cleanJson } from "@/lib/claude-lite";
import { logger } from "@/lib/logger";
import { OUTLINE_SYSTEM, outlinePrompt } from "@/lib/prompts/outline";
import { refuseEntryWriting } from "@/lib/entry-writing";
import { requireAuth } from "@/lib/auth";
import { checkInk, recordInkUsage } from "@/lib/ink";
import { inkDenied } from "@/lib/ink-denied";
import { alreadyRunning, claimFreeStep, finishFreeStep } from "@/lib/free-chapter";
import { reconcileOutline, type DraftChapter } from "@/lib/outline-reconcile";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/outline — generate chapter outline from key points
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "outline");
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait before trying again." }, {
      status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
    });
  }

  const { project_id, num_chapters } = await req.json();
  if (!project_id) {
    return NextResponse.json({ error: "project_id required" }, { status: 400 });
  }

  const supabase = createServerClient();

  // Get project + key points — verify ownership
  const [projectRes, keyPointsRes] = await Promise.all([
    supabase.from("projects").select("*").eq("id", project_id).eq("user_id", user.id).single(),
    supabase.from("key_points").select("*").eq("project_id", project_id).order("created_at"),
  ]);

  if (!projectRes.data) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const project = projectRes.data;
  const refused = refuseEntryWriting(project);
  if (refused) return refused;
  const keyPoints = keyPointsRes.data || [];

  if (keyPoints.length === 0) {
    return NextResponse.json(
      { error: "No key points found. Run analysis first." },
      { status: 400 }
    );
  }

  // Building an outline replaces every chapter in the book. Never the author's own writing.
  const { count: keptCount, error: keptError } = await supabase
    .from("chapters").select("id", { count: "exact", head: true }).eq("project_id", project_id).eq("kept", true);
  // 42703 = the column isn't there yet (before migration 039), so nothing can be kept.
  if (keptError && keptError.code !== "42703") {
    return NextResponse.json({ error: "Couldn't check your book. Nothing was changed. Try again." }, { status: 503 });
  }
  if (keptCount) {
    return NextResponse.json({ error: "This book holds writing you brought in, and a new outline would replace it. Add your recordings to the list instead.", code: "kept_entry" }, { status: 409 });
  }

  const chapterCount = num_chapters || project.num_chapters || Math.max(3, Math.ceil(keyPoints.length / 3));
  const targetWordsPerChapter = project.target_words_per_chapter || 2500;

  const basePrompt = outlinePrompt(
    keyPoints.map((kp) => ({ title: kp.title, summary: kp.summary })),
    chapterCount,
    project.audience,
    project.title,
    project.voice_profile
  ) + await loadAnalysisGuidance(project_id);

  const parseChapters = (raw: string): DraftChapter[] => {
    const parsed = JSON.parse(cleanJson(raw));
    if (!Array.isArray(parsed)) throw new Error("Outline was not a JSON array");
    return parsed as DraftChapter[];
  };

  let totalUsage = { input_tokens: 0, output_tokens: 0 };
  const addUsage = (u: { input_tokens: number; output_tokens: number }) => {
    totalUsage = {
      input_tokens: totalUsage.input_tokens + u.input_tokens,
      output_tokens: totalUsage.output_tokens + u.output_tokens,
    };
  };

  // The first outline is part of the free first chapter (migration 038); any
  // other one runs on Ink.
  const free = await claimFreeStep(user.id, "outline", project_id, OUTLINE_SYSTEM + basePrompt);
  if (free === "busy") return alreadyRunning("Your outline is already being built. Give it a minute, then refresh.");
  const onUs = free === "yes";
  if (!onUs) {
    const inkCheck = await checkInk(user.id, "outline");
    if (!inkCheck.allowed) return inkDenied(inkCheck);
  }
  const closeFree = (outcome: "done" | "failed" | "unused") =>
    finishFreeStep(user.id, "outline", project_id, outcome, { projectId: project_id, operation: "outline", model: "quality", usage: totalUsage });

  try {
    const first = await askClaudeWithUsage(OUTLINE_SYSTEM, basePrompt, { temperature: 0.5 });
    addUsage(first.usage);
    let chapters = parseChapters(first.text);

    // One corrective retry when the model ignores the requested count. Cheaper
    // and far better quality than mechanically reshaping a wrong-sized outline.
    if (chapters.length !== chapterCount) {
      logger.warn("Outline returned the wrong chapter count — retrying once", {
        route: "/api/outline",
        userId: user.id,
        meta: { project_id, requested: chapterCount, received: chapters.length },
      });
      const retry = await askClaudeWithUsage(
        OUTLINE_SYSTEM,
        `${basePrompt}\n\nYour previous attempt returned ${chapters.length} chapters. That is wrong. Return EXACTLY ${chapterCount} chapters this time, still covering every key point exactly once.`,
        { temperature: 0.3 }
      );
      addUsage(retry.usage);
      try {
        const retried = parseChapters(retry.text);
        // Keep the retry only if it is no worse than the first attempt.
        if (Math.abs(retried.length - chapterCount) < Math.abs(chapters.length - chapterCount)) {
          chapters = retried;
        }
      } catch {
        // Malformed retry — keep the first attempt and let reconcile fix it.
      }
    }

    // Structural guarantee: exact count, every key point homed exactly once.
    const { chapters: finalChapters, adjusted } = reconcileOutline(chapters, chapterCount, keyPoints.length);
    if (adjusted) {
      logger.warn("Outline reconciled to the requested shape", {
        route: "/api/outline",
        userId: user.id,
        meta: { project_id, requested: chapterCount, final: finalChapters.length },
      });
    }

    // Swap the outline in ONE transaction (migration 032). The old code deleted
    // the chapters and then inserted, as two calls: a failed insert left the
    // project with no chapters at all. The RPC also snapshots the previous
    // chapters and their written content into outline_snapshots first, so a
    // regenerate is recoverable. Regenerate still replaces, as before.
    const rows = finalChapters.map((ch) => ({
      title: ch.title,
      summary: ch.summary,
      key_point_ids: ch.key_point_ids
        .map((idx: number) => keyPoints[idx - 1]?.id)
        .filter(Boolean),
      target_word_count: targetWordsPerChapter,
    }));
    let { data: inserted, error } = await supabase.rpc("replace_project_outline", {
      p_project_id: project_id,
      p_user_id: user.id,
      p_chapters: rows,
      p_reason: "outline_regenerate",
    });

    // Deploy-order safety: if this code reaches an environment before
    // migration 032, fall back to the previous two-step write rather than
    // failing every outline. Remove once 032 is applied everywhere.
    if (error && (error.code === "PGRST202" || /Could not find the function/i.test(error.message ?? ""))) {
      logger.warn("replace_project_outline missing; using legacy outline write", { route: "/api/outline", meta: { project_id } });
      await supabase.from("chapters").delete().eq("project_id", project_id);
      ({ data: inserted, error } = await supabase
        .from("chapters")
        .insert(rows.map((r, i) => ({ ...r, project_id, chapter_number: i + 1, sort_order: i })))
        .select());
    }

    if (error) throw error;

    // Bill after the outline is known-good (parse-before-bill). Covers both the
    // first attempt and the corrective retry. A settle failure is a loud log
    // line, never a customer-facing error on work already delivered.
    if (onUs) await closeFree("done");
    else await recordInkUsage(user.id, project_id, "outline", "quality", totalUsage).catch((billErr) =>
      logger.error("outline: Ink settle failed after successful generation", {
        route: "/api/outline",
        userId: user.id,
        error: billErr,
        meta: { project_id },
      })
    );

    return NextResponse.json(inserted);
  } catch (err) {
    // The vendor calls happened even if parsing or insertion did not — bill for
    // what was actually consumed rather than eating it.
    const reached = totalUsage.input_tokens > 0 || totalUsage.output_tokens > 0;
    if (onUs) await closeFree(reached ? "failed" : "unused");
    else if (reached) {
      await recordInkUsage(user.id, project_id, "outline", "quality", totalUsage).catch(() => {});
    }
    const message = err instanceof Error ? err.message : "Failed to parse outline";
    logger.error(message, {
      route: "/api/outline",
      userId: user.id,
      error: err,
      meta: { project_id },
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
