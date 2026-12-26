import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { listDeleted, readBoardOps, SAVE_ERRORS } from "@/lib/outline-save";

// POST /api/project/[id]/board: one auto-save of the outline board, all or nothing.
// Deleting sets a chapter or point aside (migration 036); it never wipes text.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const { id } = await params;

  const ops = readBoardOps(await req.json().catch(() => null));
  if (!ops) return NextResponse.json({ error: "That change couldn't be read. Reload the page and try again." }, { status: 400 });

  // The function checks that the book is this author's.
  const { error } = await createServerClient().rpc("save_outline_board", { p_project_id: id, p_user_id: user.id, p_ops: ops });
  if (error) {
    const known = Object.entries(SAVE_ERRORS).find(([code]) => error.message?.includes(code));
    if (known) return NextResponse.json({ code: known[0], error: known[1].message }, { status: known[1].status });
    logger.error("Outline board save failed", { route: "/api/project/[id]/board", userId: user.id, meta: { projectId: id }, error });
    return NextResponse.json({ error: "Your change wasn't saved. Try again." }, { status: 500 });
  }
  return NextResponse.json({ saved: true });
}

// GET /api/project/[id]/board: what the author deleted from this book.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const { id } = await params;
  const supabase = createServerClient();

  const { data: project } = await supabase.from("projects").select("id").eq("id", id).eq("user_id", user.id).single();
  if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

  const [chapters, points] = await Promise.all([
    supabase.from("chapters").select("*").eq("deleted_from", id),
    supabase.from("key_points").select("*").eq("deleted_from", id),
  ]);
  const versions = chapters.data?.length
    ? await supabase.from("chapter_contents").select("chapter_id, version, word_count").in("chapter_id", chapters.data.map((c) => c.id))
    : { data: [], error: null };
  const error = chapters.error || points.error || versions.error;
  if (error) {
    logger.error("Couldn't list deleted chapters", { route: "/api/project/[id]/board", userId: user.id, meta: { projectId: id }, error });
    return NextResponse.json({ error: "Couldn't load what you deleted. Try again." }, { status: 500 });
  }
  return NextResponse.json(listDeleted(id, chapters.data || [], points.data || [], versions.data || []));
}
