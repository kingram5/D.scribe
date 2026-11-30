import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { parseVersion } from "@/lib/version-history";
import { chapterBusyReason } from "@/lib/version-history-server";

// POST /api/chapter-content/[chapterId]/restore { version }
//
// Copies an older version's text into a NEW newest version, generation_params
// {restored_from: N}. Old rows are never changed or deleted, so a restore can
// itself be undone by restoring again. No model call, no Ink.
//
// Deliberately NOT done here: the editorial-memory diff PATCH runs on a manual
// save (style_deltas + the distill counter). Going back to an older version is
// not an edit the author made to generated text, so it teaches nothing.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ chapterId: string }> }
) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { chapterId } = await params;
  const body = await req.json().catch(() => null);
  const version = parseVersion(body?.version);
  if (version === null) {
    return NextResponse.json({ error: "version (a positive whole number) is required" }, { status: 400 });
  }
  const supabase = createServerClient();

  // Ownership: chapter -> project -> user. The service client bypasses RLS, so
  // this is the only wall; someone else's chapter reads as missing.
  const { data: chapter } = await supabase
    .from("chapters")
    .select("id, project_id, chapter_number, status, updated_at")
    .eq("id", chapterId)
    .single();
  if (!chapter) {
    return NextResponse.json({ error: "Chapter not found" }, { status: 404 });
  }
  const { data: projectOwner } = await supabase
    .from("projects")
    .select("id")
    .eq("id", chapter.project_id)
    .eq("user_id", user.id)
    .single();
  if (!projectOwner) {
    return NextResponse.json({ error: "Chapter not found" }, { status: 404 });
  }

  // Never restore underneath work that is about to save its own version.
  const busy = await chapterBusyReason(supabase, user.id, chapter);
  if (busy) {
    return NextResponse.json({ error: busy, reason: "busy" }, { status: 409 });
  }

  const { data: source } = await supabase
    .from("chapter_contents")
    .select("version, content, word_count")
    .eq("chapter_id", chapterId)
    .eq("version", version)
    .maybeSingle();
  if (!source) {
    return NextResponse.json({ error: "That version doesn't exist" }, { status: 404 });
  }
  if (!source.content?.trim()) {
    return NextResponse.json({ error: "That version is empty, so there's nothing to restore.", reason: "empty" }, { status: 409 });
  }

  // Same race handling as PATCH: two writers can read the same latest version;
  // on the unique (chapter_id, version) collision, re-read and try again.
  let data: Record<string, unknown> | null = null;
  let error: { code?: string; message: string } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: latest } = await supabase
      .from("chapter_contents")
      .select("version")
      .eq("chapter_id", chapterId)
      .order("version", { ascending: false })
      .limit(1);
    const latestVersion = latest?.[0]?.version || 0;
    if (latestVersion === version) {
      return NextResponse.json({ error: "That's already your current version.", reason: "current" }, { status: 409 });
    }

    const res = await supabase
      .from("chapter_contents")
      .insert({
        chapter_id: chapterId,
        content: source.content,
        word_count: source.word_count,
        generation_params: { restored_from: version },
        version: latestVersion + 1,
      })
      .select()
      .single();
    data = res.data;
    error = res.error;
    if (!error || error.code !== "23505") break;
  }

  if (error || !data) {
    return NextResponse.json({ error: "The restore could not be saved. Try again." }, { status: 500 });
  }

  // Mirror PATCH's chapter status: a hand-chosen version reads as edited.
  await supabase
    .from("chapters")
    .update({ status: "edited" })
    .eq("id", chapterId);

  return NextResponse.json(data);
}
