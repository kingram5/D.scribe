import { validDesignPatch } from "@/lib/book-design";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { cleanTheme, isEntryBook, isOfferedFormat } from "@/lib/book-format";
import { planOrder } from "@/lib/outline-suggestions";
import { deleteAudioForProjects } from "@/lib/storage-cleanup";

// ── Mass-assignment allowlists ───────────────────────────────────────────────
// Only these columns may be set from a client-supplied PATCH body. Anything else
// (id, user_id, project_id, created_at, etc.) is dropped silently so a caller
// can't write arbitrary columns via the raw `updates` object.
const PROJECT_FIELDS = [
  "page_style",
  "chapter_opening",
  "back_cover_hook",
  "title",
  "description",
  "audience",
  "num_chapters",
  "target_words_per_chapter",
  "status",
  "is_public",
  "published_excerpt",
  "published_author",
  "creative_freedom",
  "scripture_translation",
  "book_format",
  "narrative_tracker",
  "voice_profile",
] as const;

const CHAPTER_FIELDS = [
  "title",
  "summary",
  "key_point_ids",
  "blended_key_point_ids",
  "target_word_count",
  "status",
  "sort_order",
  "chapter_number",
  "theme",
] as const;

const KEY_POINT_FIELDS = [
  "title",
  "summary",
  "supporting_quotes",
  "tags",
  "relevance_score",
  "covered_in_chapter",
] as const;

const TRANSCRIPT_FIELDS = [
  "full_text",
  "segments",
  "word_count",
  "speaker_count",
] as const;

/** Build an object containing only allowlisted keys present in `body`. */
function pickAllowed(
  body: Record<string, unknown>,
  allowed: readonly string[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in body) out[key] = body[key];
  }
  return out;
}

// GET /api/project/[id] — get single project with all related data
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { id } = await params;
  const supabase = createServerClient();

  const { data: project, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 404 });

  // Fetch related data in parallel
  const [audioRes, transcriptRes, keyPointsRes, chaptersRes, nodesRes, edgesRes, prRes, deletedPointsRes, deletedChaptersRes] = await Promise.all([
    supabase.from("audio_uploads").select("*").eq("project_id", id).order("created_at"),
    supabase.from("transcripts").select("*").eq("project_id", id).order("created_at"),
    supabase.from("key_points").select("*").eq("project_id", id).order("created_at"),
    supabase.from("chapters").select("*").eq("project_id", id).order("sort_order"),
    supabase.from("mind_map_nodes").select("*").eq("project_id", id),
    supabase.from("mind_map_edges").select("*").eq("project_id", id),
    // Newest Publisher-Ready run places the project on the 9-step pipeline (null when none).
    supabase.from("pr_runs").select("status").eq("project_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    // Deleted points still prove their recording was read (migration 036).
    supabase.from("key_points").select("transcript_id, created_at").eq("deleted_from", id),
    supabase.from("chapters").select("id", { count: "exact", head: true }).eq("deleted_from", id),
  ]);

  return NextResponse.json({
    ...project,
    audio_uploads: audioRes.data || [],
    transcripts: transcriptRes.data || [],
    key_points: keyPointsRes.data || [],
    chapters: chaptersRes.data || [],
    deleted_points: deletedPointsRes.data || [],
    deleted_chapters: deletedChaptersRes.count ?? 0,
    mind_map_nodes: nodesRes.data || [],
    mind_map_edges: edgesRes.data || [],
    pr_status: prRes.data?.status ?? null,
  });
}

// PATCH /api/project/[id] — update project or chapter
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { id } = await params;
  const body = await req.json();
  const supabase = createServerClient();

  // Verify project ownership before any mutation
  const { data: projectOwner } = await supabase
    .from("projects")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (!projectOwner) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  // If chapter_id is provided, update the chapter
  if (body.chapter_id) {
    const { chapter_id } = body;
    const updates = pickAllowed(body, CHAPTER_FIELDS);
    if ("theme" in updates) {
      const theme = cleanTheme(updates.theme);
      if (theme === undefined) return NextResponse.json({ error: "That theme is too long." }, { status: 400 });
      updates.theme = theme;
    }
    const { data, error } = await supabase
      .from("chapters")
      .update(updates)
      .eq("id", chapter_id)
      .eq("project_id", id)
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json(data);
  }

  // If key_point_id is provided, update the key point
  if (body.key_point_id) {
    const { key_point_id } = body;
    const updates = pickAllowed(body, KEY_POINT_FIELDS);
    const { data, error } = await supabase
      .from("key_points")
      .update(updates)
      .eq("id", key_point_id)
      .eq("project_id", id)
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json(data);
  }

  // If chapter_order is provided, put the chapters in that order. Numbers are
  // unique per book, so swapping two one at a time always collides: move the lot
  // out of the way in one statement, then into place in another.
  if (body.chapter_order) {
    const { data: rows, error: readError } = await supabase.from("chapters").select("id, title, chapter_number").eq("project_id", id);
    if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
    const plan = planOrder(body.chapter_order, rows || []);
    if (!plan) return NextResponse.json({ reordered: false });
    const titleOf = new Map((rows || []).map((r) => [r.id, r.title]));
    const clear = Math.max(plan.length, ...(rows || []).map((r) => r.chapter_number));
    const move = (offset: number) => supabase.from("chapters").upsert(
      plan.map((p) => ({ id: p.id, project_id: id, title: titleOf.get(p.id), chapter_number: p.chapter_number + offset, sort_order: p.chapter_number + offset - 1 }))
    );
    let { error } = await move(clear);
    if (!error) {
      ({ error } = await move(0));
      if (error) ({ error } = await move(0));
    }
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ reordered: true });
  }

  // Deleting chapters and key points goes through ./board, which keeps them restorable.

  // If transcript_id is provided, update the transcript
  if (body.transcript_id) {
    const { transcript_id } = body;
    const updates = pickAllowed(body, TRANSCRIPT_FIELDS);
    const { data, error } = await supabase
      .from("transcripts")
      .update(updates)
      .eq("id", transcript_id)
      .eq("project_id", id)
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json(data);
  }

  // Allowlist: only permit safe fields for project updates
  if (body.book_format !== undefined && !isOfferedFormat(body.book_format)) {
    return NextResponse.json({ error: "Pick a kind of book from the list." }, { status: 400 });
  }
  // Chapters are rewritten and replaced freely; writing the author brought in never is.
  if (body.book_format === "chapters" && isEntryBook(projectOwner)) {
    const { data: held, error: heldError } = await supabase.from("chapters").select("id").eq("project_id", id).eq("kept", true).limit(1);
    if (heldError) return NextResponse.json({ error: "Couldn't check your book. Nothing was changed. Try again." }, { status: 503 });
    if (held?.length) return NextResponse.json({ error: "This book holds writing you brought in, so it can't become a chapters book.", code: "kept_entry" }, { status: 409 });
  }
  if (!validDesignPatch(body)) return NextResponse.json({ error: "Invalid book design" }, { status: 400 });
  const filteredBody = pickAllowed(body, PROJECT_FIELDS);

  const { data, error } = await supabase
    .from("projects")
    .update(filteredBody)
    .eq("id", id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

// DELETE /api/project/[id] — delete project (cascades)
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { id } = await params;
  const supabase = createServerClient();

  // Verify ownership before deletion
  const { data: projectOwner } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (!projectOwner) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  // Clean up R2 audio objects before the DB cascade orphans their keys.
  await deleteAudioForProjects([id]);

  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ deleted: true });
}
