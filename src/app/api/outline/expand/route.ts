import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { askClaudeWithUsage, cleanJson } from "@/lib/claude-lite";
import { logger } from "@/lib/logger";
import { OUTLINE_SYSTEM, sortPointsPrompt } from "@/lib/prompts/outline";
import { canBeWritten, pointsWaiting, readApproval, readSortReply, unassignedPoints } from "@/lib/point-sorting";
import { refuseEntryWriting } from "@/lib/entry-writing";
import { requireAuth } from "@/lib/auth";
import { checkInk, recordInkUsage } from "@/lib/ink";
import { inkDenied } from "@/lib/ink-denied";
import { logUnbilledInk } from "@/lib/ink-caps";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/outline/expand
// Body { project_id, dry_run: true }              → Claude proposes a home for each new point, no DB writes
// Body { project_id, additions: [...], chapters: [...] } → save what the author approved
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { allowed, retryAfterMs } = await checkRateLimit(user.id, "outline");
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait before trying again." }, {
      status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
    });
  }

  const body = await req.json();
  const { project_id, dry_run } = body;

  if (!project_id) {
    return NextResponse.json({ error: "project_id required" }, { status: 400 });
  }

  const supabase = createServerClient();

  const [projectRes, chaptersRes, keyPointsRes] = await Promise.all([
    supabase.from("projects").select("*").eq("id", project_id).eq("user_id", user.id).single(),
    supabase.from("chapters").select("*").eq("project_id", project_id).order("chapter_number"),
    supabase.from("key_points").select("*").eq("project_id", project_id).order("created_at"),
  ]);

  if (!projectRes.data) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const project = projectRes.data;
  const refused = refuseEntryWriting(project);
  if (refused) return refused;
  const existingChapters = chaptersRes.data || [];
  const allKeyPoints = keyPointsRes.data || [];

  const unassigned = unassignedPoints(allKeyPoints, existingChapters);

  if (unassigned.length === 0) {
    return NextResponse.json({ error: "No unassigned key points found." }, { status: 400 });
  }

  const maxExistingNumber = existingChapters.length > 0
    ? Math.max(...existingChapters.map((c) => c.chapter_number))
    : 0;

  // ── Confirm mode: save what the author approved ─────────────────────────────
  if (!dry_run) {
    const { additions, newChapters } = readApproval(body, unassigned.map((kp) => kp.id), existingChapters);
    if (additions.length === 0 && newChapters.length === 0) {
      return NextResponse.json({ error: "Nothing to add. Reload the page and try again." }, { status: 400 });
    }

    // Append to each chapter's list as it is now. A written chapter keeps its
    // status and its text: the points reach the prose when the author regenerates it.
    for (const add of additions) {
      const current = existingChapters.find((c) => c.id === add.chapter_id)?.key_point_ids ?? [];
      const { error } = await supabase
        .from("chapters")
        .update({ key_point_ids: [...current, ...add.key_point_ids] })
        .eq("id", add.chapter_id)
        .eq("project_id", project_id);
      if (error) {
        // Safe to retry: points already placed are skipped next time.
        logger.error("Failed to add points to a chapter", { route: "/api/outline/expand", userId: user.id, error });
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
    }
    if (newChapters.length === 0) return NextResponse.json([]);

    const targetWordsPerChapter = project.target_words_per_chapter || 2500;
    const { data: inserted, error } = await supabase
      .from("chapters")
      .insert(newChapters.map(({ title, summary, key_point_ids }, i) => ({
        title,
        summary,
        key_point_ids,
        project_id,
        chapter_number: maxExistingNumber + i + 1,
        target_word_count: targetWordsPerChapter,
        sort_order: maxExistingNumber + i,
        status: "outlined",
      })))
      .select();

    if (error) {
      logger.error("Failed to insert expanded chapters", { route: "/api/outline/expand", userId: user.id, error });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Update narrative_tracker with new chapter summaries
    if (project.narrative_tracker) {
      const tracker = typeof project.narrative_tracker === "string"
        ? JSON.parse(project.narrative_tracker)
        : project.narrative_tracker;

      const newSummaries = (inserted || []).map((c: { chapter_number: number; title: string; summary: string }) => ({
        chapter: c.chapter_number,
        title: c.title,
        summary: c.summary,
      }));

      tracker.chapter_summaries = [...(tracker.chapter_summaries || []), ...newSummaries];
      tracker.arc_position = `After chapter ${maxExistingNumber + newChapters.length}`;

      await supabase
        .from("projects")
        .update({ narrative_tracker: tracker })
        .eq("id", project_id);
    }

    // Tell the board which of its dotted chapters each saved one is.
    return NextResponse.json((inserted || []).map((c) => ({ ...c, ref: newChapters[c.chapter_number - maxExistingNumber - 1]?.ref })));
  }

  // ── Dry-run mode: call Claude, return proposal ──────────────────────────────
  // Pre-flight Ink check (only dry-run calls Claude; confirm is a DB insert)
  const inkCheck = await checkInk(user.id, "outline");
  if (!inkCheck.allowed) {
    return inkDenied(inkCheck);
  }

  const titleOf = new Map(allKeyPoints.map((kp) => [kp.id, kp.title]));
  let unbilled: { input_tokens: number; output_tokens: number } | null = null;
  try {
    const { text: raw, usage } = await askClaudeWithUsage(
      OUTLINE_SYSTEM,
      sortPointsPrompt(
        unassigned.map((kp) => ({ title: kp.title, summary: kp.summary })),
        existingChapters.filter(canBeWritten).map((c) => ({
          chapter_number: c.chapter_number,
          title: c.title,
          summary: c.summary,
          points: (c.key_point_ids ?? []).map((id: string) => titleOf.get(id)).filter(Boolean),
        })),
        project.audience,
        project.title,
        project.voice_profile
      ),
      { temperature: 0.3 }
    );
    unbilled = usage;
    const proposal = readSortReply(JSON.parse(cleanJson(raw)), unassigned.map((kp) => kp.id), existingChapters);

    // Bill only for a proposal the author can use (parse before bill, as in /api/outline).
    unbilled = null;
    await recordInkUsage(user.id, project_id, "outline", "quality", usage);

    return NextResponse.json({
      ...proposal,
      unassigned_count: unassigned.length,
      starts_at: maxExistingNumber + 1,
    });
  } catch (err) {
    if (unbilled) await logUnbilledInk(user.id, project_id, "outline", "quality", unbilled);
    logger.error("Sorting new points failed", { route: "/api/outline/expand", userId: user.id, error: err });
    return NextResponse.json({ error: "Sorting didn't finish. Nothing was changed. Try again." }, { status: 500 });
  }
}

// GET /api/outline/expand?project_id=... → { points_waiting: { [chapter_id]: count } }
// Written chapters whose draft doesn't include every point now in them.
export async function GET(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const projectId = req.nextUrl.searchParams.get("project_id");
  if (!projectId) return NextResponse.json({ error: "project_id required" }, { status: 400 });

  const supabase = createServerClient();
  const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).eq("user_id", user.id).single();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const [chaptersRes, pointsRes] = await Promise.all([
    supabase.from("chapters").select("id, chapter_number, key_point_ids").eq("project_id", projectId),
    supabase.from("key_points").select("id, created_at").eq("project_id", projectId),
  ]);
  const chapters = chaptersRes.data || [];
  const { data: versions } = await supabase
    .from("chapter_contents")
    .select("chapter_id, version, created_at, generation_params")
    .in("chapter_id", chapters.map((c) => c.id));

  return NextResponse.json({ points_waiting: pointsWaiting(chapters, pointsRes.data || [], versions || []) });
}
