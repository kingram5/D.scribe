import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase";
import { requireAuth } from "@/lib/auth";
import { isEntryBook } from "@/lib/book-format";
import { readEntries } from "@/lib/entry-split";
import { logger } from "@/lib/logger";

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
