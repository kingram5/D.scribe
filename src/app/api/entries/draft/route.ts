import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isMode, trimSpans } from "@/lib/entries/draft";
import { draftView, freshDraft, loadDraft, settle } from "@/lib/entries/draft-server";
import { loadBook, openBook } from "@/lib/entries/server";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase";

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });
const MOVED = "Your book changed in another window. Here it is as it stands now.";

// GET /api/entries/draft?project_id=: every prayer with its choice and its text.
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const book = await loadBook(createServerClient(), user.id, req.nextUrl.searchParams.get("project_id"));
  if (book instanceof NextResponse) return book;
  const draft = await loadDraft(book);
  return draft instanceof NextResponse ? draft : NextResponse.json(draftView(book, draft));
}

// PATCH /api/entries/draft { project_id, action, ... }: no model, no Ink.
//   settle                      put the author's own words in the book where that is the choice
//   mode  { mode, id? }         keep or improve, for one prayer or (no id) all of them
//   trim  { id, end: "first" | "last" }   take a sentence off; it is a leftover word again
//   agree                       the first ones feel right
// After every one, what needs no writing is put in place.
export async function PATCH(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const opened = await openBook(req, user.id, { key: "entries", max: 120 });
  if (opened instanceof NextResponse) return opened;
  const { book, body } = opened;
  const own = { p_project_id: book.project.id, p_user_id: book.userId };
  const entry = book.entries.find((e) => e.id === body.id);
  if (body.id !== undefined && !entry) return refuse(MOVED, 409);

  try {
    switch (body.action) {
      case "settle":
        break;
      case "mode": {
        if (!isMode(body.mode)) return refuse("Pick keep or improve.");
        const { data, error } = await book.db.rpc("set_entry_mode", { ...own, p_id: entry?.id ?? null, p_mode: body.mode });
        if (error) throw error;
        if (!data) return refuse(MOVED, 409);
        break;
      }
      case "trim": {
        if (!entry?.source_spans || (body.end !== "first" && body.end !== "last")) return refuse(MOVED, 409);
        const to = trimSpans(book.transcripts, entry.source_spans, body.end);
        if (!to) return refuse("That's the only sentence in this prayer.");
        const { data, error } = await book.db.rpc("trim_entry", { ...own, p_id: entry.id, p_from: entry.source_spans, p_to: to });
        if (error) throw error;
        if (!data) return refuse(MOVED, 409);
        break;
      }
      case "agree": {
        const draft = await loadDraft(book);
        if (draft instanceof NextResponse) return draft;
        const { error } = await book.db.from("projects").update({ entry_feel: { ...draft.feel, agreed: true } }).eq("id", book.project.id).eq("user_id", book.userId);
        if (error) throw error;
        break;
      }
      default:
        return refuse("Unknown action.");
    }
    // Read again: the choice or the words may just have changed.
    const again = await loadBook(book.db, book.userId, book.project.id);
    if (again instanceof NextResponse) return again;
    const draft = await loadDraft(again);
    if (draft instanceof NextResponse) return draft;
    await settle(again, draft);
    return freshDraft(again);
  } catch (error) {
    logger.error("prayer draft change failed", { route: "/api/entries/draft", userId: book.userId, meta: { project_id: book.project.id, action: body.action }, error });
    return refuse("That didn't save. Try again.", 500);
  }
}
