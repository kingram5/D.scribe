import { validDesignPatch } from "@/lib/book-design";
import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { heldRev, scanOf, withScan } from "@/lib/documents/scan";
import { planOrder } from "@/lib/outline-suggestions";
import type { SpeakerMap } from "@/lib/speakers";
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
  const [audioRes, transcriptRes, keyPointsRes, chaptersRes, nodesRes, edgesRes, prRes] = await Promise.all([
    supabase.from("audio_uploads").select("*").eq("project_id", id).order("created_at"),
    supabase.from("transcripts").select("*").eq("project_id", id).order("created_at"),
    supabase.from("key_points").select("*").eq("project_id", id).order("created_at"),
    supabase.from("chapters").select("*").eq("project_id", id).order("sort_order"),
    supabase.from("mind_map_nodes").select("*").eq("project_id", id),
    supabase.from("mind_map_edges").select("*").eq("project_id", id),
    // Newest Publisher-Ready run places the project on the 9-step pipeline (null when none).
    supabase.from("pr_runs").select("status").eq("project_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  return NextResponse.json({
    ...project,
    audio_uploads: audioRes.data || [],
    transcripts: transcriptRes.data || [],
    key_points: keyPointsRes.data || [],
    chapters: chaptersRes.data || [],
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
    .select("id")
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

  // If delete_key_point_id is provided, delete the key point and clean up chapter references
  if (body.delete_key_point_id) {
    const kpId = body.delete_key_point_id;
    // Remove from all chapters' key_point_ids
    const { data: chapters } = await supabase
      .from("chapters")
      .select("id, key_point_ids, blended_key_point_ids")
      .eq("project_id", id);
    if (chapters) {
      for (const ch of chapters) {
        const kpIds = (ch.key_point_ids || []).filter((kid: string) => kid !== kpId);
        const blended = (ch.blended_key_point_ids || []).filter((kid: string) => kid !== kpId);
        if (kpIds.length !== (ch.key_point_ids || []).length) {
          await supabase.from("chapters").update({ key_point_ids: kpIds, blended_key_point_ids: blended }).eq("id", ch.id);
        }
      }
    }
    const { error } = await supabase.from("key_points").delete().eq("id", kpId).eq("project_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ deleted: true });
  }

  // If delete_chapter_id is provided, delete chapter and renumber
  if (body.delete_chapter_id) {
    const chId = body.delete_chapter_id;
    const { error } = await supabase.from("chapters").delete().eq("id", chId).eq("project_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    // Renumber remaining chapters
    const { data: remaining } = await supabase
      .from("chapters")
      .select("id")
      .eq("project_id", id)
      .order("sort_order");
    if (remaining) {
      for (let i = 0; i < remaining.length; i++) {
        await supabase.from("chapters").update({ chapter_number: i + 1, sort_order: i }).eq("id", remaining[i].id);
      }
    }
    return NextResponse.json({ deleted: true });
  }

  // If transcript_id is provided, update the transcript
  if (body.transcript_id) {
    const { transcript_id } = body;
    const updates = pickAllowed(body, TRANSCRIPT_FIELDS);
    // A photographed document can gain a page while it is being edited. The
    // edit was made to one version of it, so it only lands on that version:
    // otherwise it would wipe out a page the writer has just paid for.
    if (typeof body.scan_rev === "string") {
      const { data: tx } = await supabase.from("transcripts").select("speaker_map").eq("id", transcript_id).eq("project_id", id).maybeSingle();
      const scan = scanOf(tx?.speaker_map as SpeakerMap | null);
      const { data: rows, error } = !scan || scan.rev !== body.scan_rev ? { data: null, error: null } : await supabase
        .from("transcripts")
        .update({ ...updates, speaker_map: withScan(tx!.speaker_map as SpeakerMap, { ...scan, rev: crypto.randomUUID() }) })
        .eq("id", transcript_id)
        .eq("project_id", id)
        .contains("speaker_map", heldRev(body.scan_rev))
        .select();
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      if (!rows?.length) return NextResponse.json({ error: "A page was added while you were editing, so this wasn't saved. Copy your change, reload the page, and paste it in." }, { status: 409 });
      return NextResponse.json(rows[0]);
    }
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
