import { NextResponse } from "next/server";
import { isEntryBook } from "@/lib/book-format";
import { refuseKept } from "@/lib/kept";
import { createServerClient } from "@/lib/supabase";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";

/**
 * T.H.E.O. doesn't write devotionals or collections yet: the writers behind
 * every button are built, and priced, for whole chapters. Routes that write
 * ask this before Ink and before any model call. The author's own writing
 * (imports, the editor) never passes through here.
 */
export function refuseEntryWriting(project: { book_format?: string | null } | null | undefined): NextResponse | null {
  return isEntryBook(project) ? NextResponse.json({ error: ENTRY_WRITING_MESSAGE, code: "entries_not_written_yet" }, { status: 409 }) : null;
}

/** The same, for routes that check Ink before they load the book. A book that isn't this user's is left to the route's own check. */
export async function refuseEntryWritingFor(userId: string, at: { projectId?: unknown; chapterId?: unknown; runId?: unknown }): Promise<NextResponse | null> {
  const db = createServerClient();
  let projectId = at.projectId, chapter: { project_id: string; kept?: boolean | null } | null = null;
  if (at.chapterId) {
    chapter = (await db.from("chapters").select("*").eq("id", at.chapterId as string).maybeSingle()).data;
    projectId = chapter?.project_id;
  } else if (at.runId) {
    projectId = (await db.from("pr_runs").select("project_id").eq("id", at.runId as string).eq("user_id", userId).maybeSingle()).data?.project_id;
  }
  if (!projectId) return null;
  const { data: project } = await db.from("projects").select("*").eq("id", projectId as string).eq("user_id", userId).maybeSingle();
  return isEntryBook(project) ? refuseKept(chapter) ?? refuseEntryWriting(project) : null;
}
