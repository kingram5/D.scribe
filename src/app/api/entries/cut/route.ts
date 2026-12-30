import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { askClaudeWithUsage } from "@/lib/claude-lite";
import { CUT_SYSTEM, cutTranscript } from "@/lib/entries/cut";
import { freshView, logUsage, openBook, targetWords, uncut } from "@/lib/entries/server";
import { logger } from "@/lib/logger";

export const maxDuration = 300;

// POST /api/entries/cut { project_id }: cut the oldest recording that hasn't been
// into entries. One recording per call; the page calls again while `uncut` > 0.
// The model only answers with sentence numbers. Nothing is saved unless the whole
// recording was cut.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const opened = await openBook(req, user.id, { key: "analyze", max: 30, model: true });
  if (opened instanceof NextResponse) return opened;
  const { book } = opened;
  const t = uncut(book)[0];
  if (!t) return freshView(book);

  try {
    const cut = await cutTranscript(t, async (prompt) => {
      const { text, usage } = await askClaudeWithUsage(CUT_SYSTEM, prompt, { temperature: 0, maxTokens: 16000 });
      logUsage("cut", book, usage, { transcript_id: t.id });
      return text;
    });
    const { error } = await book.db.rpc("save_entry_cut", {
      p_project_id: book.project.id, p_user_id: book.userId, p_transcript_id: t.id, p_entries: cut, p_target_words: targetWords(book),
    });
    if (error) throw error;
  } catch (error) {
    logger.error("entry cut failed", { route: "/api/entries/cut", userId: book.userId, meta: { project_id: book.project.id, transcript_id: t.id }, error });
    return NextResponse.json({ error: "Sorting this recording didn't finish. Nothing was changed, so you can try again." }, { status: 502 });
  }
  return freshView(book);
}
