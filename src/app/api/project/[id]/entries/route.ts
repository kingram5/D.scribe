import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { cleanTheme, isEntryBook } from "@/lib/book-format";
import { readEntries } from "@/lib/entry-split";
import { loadProjectForExport } from "@/lib/export/load-chapters";
import { logger } from "@/lib/logger";

// GET /api/project/[id]/entries: the newest text of every entry in one request.
// One request per entry would run a long book into the per-person request limit,
// and a refused entry looks like an empty one.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const { id } = await params;
  const loaded = await loadProjectForExport(id, user.id);
  if (!loaded) return NextResponse.json({ error: "We couldn't find this book." }, { status: 404 });
  return NextResponse.json({ contents: loaded.ready.map((c) => ({ ...c.content, chapter_id: c.id })) });
}

// POST /api/project/[id]/entries: finished writing, saved word for word as kept
// entries at the end of the book. All or nothing. No model, no Ink.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const { id } = await params;

  const read = readEntries(await req.json().catch(() => null));
  if ("error" in read) return NextResponse.json({ error: read.error }, { status: 400 });

  const supabase = createServerClient();
  const { data: project } = await supabase.from("projects").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!project) return NextResponse.json({ error: "We couldn't find this book." }, { status: 404 });
  if (!isEntryBook(project)) {
    return NextResponse.json({ error: "This is a chapters book. Change it to a devotional or collection on the Structure step first." }, { status: 409 });
  }

  const { data, error } = await supabase.rpc("save_kept_entries", { p_project_id: id, p_user_id: user.id, p_entries: read.entries });
  if (error) {
    logger.error("Saving finished writing failed", { route: "/api/project/[id]/entries", userId: user.id, meta: { projectId: id, pieces: read.entries.length }, error });
    return NextResponse.json({ error: "Your writing wasn't saved. Nothing was changed. Try again." }, { status: 500 });
  }
  return NextResponse.json({ added: data, sent: read.entries.length });
}

// PATCH /api/project/[id]/entries { from, to }: rename a theme on every entry that has it.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const from = cleanTheme(body?.from);
  const to = cleanTheme(body?.to);
  if (!from || to === undefined) return NextResponse.json({ error: "That theme couldn't be read." }, { status: 400 });

  const supabase = createServerClient();
  const { data: project } = await supabase.from("projects").select("id").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!project) return NextResponse.json({ error: "We couldn't find this book." }, { status: 404 });
  const { error } = await supabase.from("chapters").update({ theme: to }).eq("project_id", id).eq("theme", from);
  if (error) {
    logger.error("Renaming a theme failed", { route: "/api/project/[id]/entries", userId: user.id, meta: { projectId: id }, error });
    return NextResponse.json({ error: "The theme wasn't renamed. Try again." }, { status: 500 });
  }
  return NextResponse.json({ saved: true });
}
