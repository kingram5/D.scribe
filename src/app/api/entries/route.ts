import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { cleanTitle } from "@/lib/entries/cut";
import { cleanTheme, ideasOnShow, isOpen, OTHER_THEME } from "@/lib/entries/ideas";
import { freshView, loadBook, openBook, spansOf, targetWords, viewOf } from "@/lib/entries/server";
import { recopy, takeHeading } from "@/lib/entries/spans";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase";

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });
const MOVED = "Your book changed in another window. Here it is as it stands now.";

// GET /api/entries?project_id=: the prayers by theme, the open ideas, the leftover words.
export async function GET(req: NextRequest) {
  const { user, error } = await requireAuth();
  if (error) return error;
  const book = await loadBook(createServerClient(), user.id, req.nextUrl.searchParams.get("project_id"));
  return book instanceof NextResponse ? book : NextResponse.json(viewOf(book));
}

// PATCH /api/entries { project_id, action, ... }: the author's own changes. No model, no Ink.
//   pick    { idea_id, pick: "talk" | "write" | null }
//   skip    { idea_id? }          one idea, or every idea not picked
//   done                          the ideas picked for writing become prayers
//   arrange { order: [{ id, theme }] }   every prayer, in reading order
//   retitle { id, title }
//   remove  { ids, theme? }       their words go back to the leftovers; with a theme, its open ideas go too
//   keep    { spans, theme }      leftover words become a prayer
//   repeat  { first, second, keep: "first" | "second" | "both" }   two that look the same: the
//                                 one not kept goes back to the leftovers; both = never asked again
export async function PATCH(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const opened = await openBook(req, user.id, { key: "entries", max: 120 });
  if (opened instanceof NextResponse) return opened;
  const { book, body } = opened;
  const { db, project, userId } = book;
  const own = { p_project_id: project.id, p_user_id: userId };
  const ids = new Set(book.entries.map((e) => e.id));
  let failed: unknown = null;

  switch (body.action) {
    case "pick": {
      if (body.pick !== null && body.pick !== "talk" && body.pick !== "write") return refuse("Pick talk or write.");
      if (!book.ideas.some((i) => i.id === body.idea_id && isOpen(i))) return refuse(MOVED, 409);
      failed = (await db.from("entry_ideas").update({ pick: body.pick }).eq("id", body.idea_id).eq("project_id", project.id)).error;
      break;
    }
    case "skip": {
      const shown = ideasOnShow(project.num_chapters, book.entries.length, book.ideas);
      const skip = shown.filter((i) => (body.idea_id === undefined ? !i.pick : i.id === body.idea_id)).map((i) => i.id);
      if (skip.length) failed = (await db.from("entry_ideas").update({ skipped: true }).in("id", skip).eq("project_id", project.id)).error;
      break;
    }
    case "done":
      failed = (await db.rpc("add_picked_ideas", { ...own, p_target_words: targetWords(book) })).error;
      break;
    case "arrange": {
      const order = Array.isArray(body.order) ? (body.order as { id?: unknown; theme?: unknown }[]) : [];
      if (!order.every((o) => typeof o?.id === "string" && ids.has(o.id)) || order.length !== ids.size) return refuse(MOVED, 409);
      const themes = order.map((o) => cleanTheme(o.theme));
      if (themes.some((t) => !t)) return refuse("A theme needs a name.");
      const { data, error } = await db.rpc("arrange_entries", { ...own, p_order: order.map((o, i) => ({ id: o.id, theme: themes[i] })) });
      if (!error && !data) return refuse(MOVED, 409);
      failed = error;
      // An idea follows its theme when the theme is renamed.
      const { from, to } = (body.renamed ?? {}) as { from?: unknown; to?: unknown };
      if (!failed && typeof from === "string" && cleanTheme(to)) {
        failed = (await db.from("entry_ideas").update({ theme: cleanTheme(to) }).eq("project_id", project.id).eq("theme", from)).error;
      }
      break;
    }
    case "retitle": {
      const title = cleanTitle(body.title);
      if (!title) return refuse("A prayer needs a title.");
      if (typeof body.id !== "string" || !ids.has(body.id)) return refuse(MOVED, 409);
      failed = (await db.from("chapters").update({ title }).eq("id", body.id).eq("project_id", project.id)).error;
      break;
    }
    case "remove": {
      const gone = Array.isArray(body.ids) ? body.ids.filter((i): i is string => typeof i === "string" && ids.has(i)) : [];
      const ideas = book.ideas.filter((i) => isOpen(i) && typeof body.theme === "string" && i.theme === body.theme).map((i) => i.id);
      if (!gone.length && !ideas.length) return refuse(MOVED, 409);
      if (gone.length) failed = (await db.rpc("remove_entries", { ...own, p_ids: gone })).error;
      if (!failed && ideas.length) failed = (await db.from("entry_ideas").update({ skipped: true }).in("id", ideas).eq("project_id", project.id)).error;
      break;
    }
    case "keep": {
      const copy = recopy(book.transcripts, body.spans, spansOf(book));
      if (!copy) return refuse(MOVED, 409);
      const { title: heading, spans } = takeHeading(book.transcripts, copy);
      const title = cleanTitle(body.title) || cleanTitle(heading) || spans[0].text.split(/\s+/).slice(0, 7).join(" ");
      failed = (await db.rpc("add_entry", { ...own, p_title: title, p_theme: cleanTheme(body.theme) || OTHER_THEME, p_spans: spans, p_target_words: targetWords(book) })).error;
      break;
    }
    case "repeat": {
      const { first, second, keep } = body;
      if (keep !== "first" && keep !== "second" && keep !== "both") return refuse("Pick one, or keep both.");
      if (typeof first !== "string" || typeof second !== "string" || !ids.has(first) || !ids.has(second)) return refuse(MOVED, 409);
      const { data, error } = await db.rpc("settle_repeat", { ...own, p_first: first, p_second: second, p_drop: keep === "both" ? null : keep === "first" ? second : first });
      if (!error && !data) return refuse(MOVED, 409);
      failed = error;
      break;
    }
    default:
      return refuse("Unknown action.");
  }
  if (failed) {
    logger.error("entry change failed", { route: "/api/entries", userId, meta: { project_id: project.id, action: body.action }, error: failed });
    return refuse("That didn't save. Try again.", 500);
  }
  return freshView(book);
}
