import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { askClaudeWithUsage } from "@/lib/claude-lite";
import { IDEAS_SYSTEM, ideasNeeded, ideasPrompt, readIdeas } from "@/lib/entries/ideas";
import { freshView, loadBook, logUsage, openBook } from "@/lib/entries/server";
import { spansText } from "@/lib/entries/spans";
import { logger } from "@/lib/logger";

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

  try {
    const list = book.entries.map((e) => ({
      id: e.id, title: e.title, theme: e.theme,
      opening: e.source_spans ? spansText(e.source_spans).split(/\s+/).slice(0, 25).join(" ") : "",
    }));
    const avoid = book.ideas.map((i) => i.title);
    const { text, usage } = await askClaudeWithUsage(IDEAS_SYSTEM, ideasPrompt(book.project, list, needed, avoid), { temperature: 0.7, maxTokens: 16000 });
    logUsage("ideas", book, usage, { needed });
    const { themeOf, ideas } = readIdeas(text, list, needed, avoid);

    // The book may have moved while the model was thinking (a second tab, a delete).
    const now = await loadBook(book.db, book.userId, book.project.id);
    if (now instanceof NextResponse) return now;
    if (now.entries.some((e) => !e.theme)) {
      const { data: ok, error } = await book.db.rpc("arrange_entries", {
        p_project_id: book.project.id, p_user_id: book.userId,
        // New ones go behind what is there: a theme never moves because a prayer joined it.
        p_order: [...now.entries.filter((e) => e.theme), ...now.entries.filter((e) => !e.theme)].map((e) => ({ id: e.id, theme: e.theme ?? themeOf.get(e.id) ?? null })),
      });
      if (error) throw error;
      if (!ok) return NextResponse.json({ error: "Your book changed while we were sorting. Try again." }, { status: 409 });
    }
    const room = ideasNeeded(target, now.entries.length, now.ideas);
    const from = Math.max(0, ...now.ideas.map((i) => i.sort_order)) + 1;
    const rows = ideas.slice(0, room).map((i, n) => ({ project_id: book.project.id, theme: i.theme, title: i.title, sort_order: from + n }));
    if (rows.length) {
      const { error } = await book.db.from("entry_ideas").insert(rows);
      if (error) throw error;
    }
  } catch (error) {
    logger.error("entry ideas failed", { route: "/api/entries/ideas", userId: book.userId, meta: { project_id: book.project.id }, error });
    return NextResponse.json({ error: "Grouping your prayers didn't finish. They're all safe, so you can try again." }, { status: 502 });
  }
  return freshView(book);
}
