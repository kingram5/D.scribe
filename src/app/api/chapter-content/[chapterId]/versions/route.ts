import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { versionLabel, type VersionSummary } from "@/lib/version-history";

/** Far above any real chapter (prod max is 10); keeps one response bounded. */
const MAX_VERSIONS = 500;

// GET /api/chapter-content/[chapterId]/versions: every saved version of a
// chapter, newest first. Metadata only, never the text (see ./[version]).
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ chapterId: string }> }
) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { chapterId } = await params;
  const supabase = createServerClient();

  // The service client bypasses RLS: this chapter -> project -> user check is
  // the only wall. A chapter that isn't the caller's reads as missing.
  const { data: chapter } = await supabase
    .from("chapters")
    .select("project_id")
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

  const { data, error } = await supabase
    .from("chapter_contents")
    .select("version, created_at, word_count, generation_params")
    .eq("chapter_id", chapterId)
    .order("version", { ascending: false })
    .limit(MAX_VERSIONS);
  if (error) {
    return NextResponse.json({ error: "Could not load this chapter's versions" }, { status: 500 });
  }

  const versions: VersionSummary[] = (data || [])
    .map((row) => ({
      version: row.version,
      created_at: row.created_at,
      word_count: row.word_count ?? 0,
      label: versionLabel(row.generation_params),
    }))
    .sort((a, b) => b.version - a.version);
  return NextResponse.json({ versions });
}
