import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { parseVersion, versionLabel, type VersionDetail } from "@/lib/version-history";

// GET /api/chapter-content/[chapterId]/versions/[version]: one saved
// version's text, for the read-only preview in Version history.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ chapterId: string; version: string }> }
) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;

  const { chapterId, version: rawVersion } = await params;
  const version = parseVersion(rawVersion);
  if (version === null) {
    return NextResponse.json({ error: "version must be a positive whole number" }, { status: 400 });
  }
  const supabase = createServerClient();

  // Ownership: chapter -> project -> user (the service client bypasses RLS).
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

  // Looked up by (chapter, version) only: never by a row id from the client.
  const { data: row } = await supabase
    .from("chapter_contents")
    .select("version, created_at, word_count, content, generation_params")
    .eq("chapter_id", chapterId)
    .eq("version", version)
    .maybeSingle();
  if (!row) {
    return NextResponse.json({ error: "That version doesn't exist" }, { status: 404 });
  }

  const detail: VersionDetail = {
    version: row.version,
    created_at: row.created_at,
    word_count: row.word_count ?? 0,
    label: versionLabel(row.generation_params),
    content: row.content ?? "",
  };
  return NextResponse.json(detail);
}
