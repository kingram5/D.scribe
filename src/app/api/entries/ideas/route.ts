import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { IDEAS_SYSTEM, ideasNeeded, ideasPrompt, readIdeas } from "@/lib/entries/ideas";
import { freshView, openBook, withInk } from "@/lib/entries/server";
import { spansText } from "@/lib/entries/spans";

export const maxDuration = 120;

// POST /api/entries/ideas { project_id }: put prayers without a theme under one, and
// suggest ideas for the ones still missing. Ideas are only titles; nothing is written.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const opened = await openBook(req, user.id, { key: "analyze", max: 30, model: true });
  if (opened instanceof NextResponse) return opened;
  const { book } = opened;
  const target = book.project.num_chapters;
  const needed = ideasNeeded(target, book.entries.length, book.ideas);
  if (needed === 0 && book.entries.every((e) => e.theme)) return freshView(book);
  if (book.entries.length === 0) return NextResponse.json({ error: "There are no prayers to group yet." }, { status: 400 });

  return withInk(book, "ideas", "Grouping your prayers didn't finish. They're all safe, so you can try again.", async (ask, charge) => {
    const list = book.entries.map((e) => ({
      id: e.id, title: e.title, theme: e.theme,
      opening: e.source_spans ? spansText(e.source_spans).split(/\s+/).slice(0, 25).join(" ") : "",
    }));
    const avoid = book.ideas.map((i) => i.title);
    const { themeOf, ideas } = readIdeas(await ask(IDEAS_SYSTEM, ideasPrompt(book.project, list, needed, avoid), { temperature: 0.7, maxTokens: 16000 }), list, needed, avoid);
    // The book may have moved while the model was thinking (a second tab, a delete). The
    // database only adds what is still missing, and charges only when that is something.
    const { error } = await book.db.rpc("save_entry_ideas", {
      p_project_id: book.project.id, p_user_id: book.userId, p_target: target,
      p_themes: list.filter((e) => !e.theme).map((e) => ({ id: e.id, theme: themeOf.get(e.id) })), p_ideas: ideas, p_charge: charge(),
    });
    if (error) throw error;
  });
}
