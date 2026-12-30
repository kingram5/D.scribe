import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { cutSystem, cutTranscript } from "@/lib/entries/cut";
import { freshView, openBook, sourceOf, targetWords, uncut, withInk } from "@/lib/entries/server";

export const maxDuration = 300;

// POST /api/entries/cut { project_id }: cut the oldest recording or document that
// hasn't been into entries. One per call; the page calls again while any are `waiting`.
// The model only answers with sentence numbers. Nothing is saved unless the whole
// of it was cut, and each one is charged once, when it is saved.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const opened = await openBook(req, user.id, { key: "analyze", max: 30, model: true });
  if (opened instanceof NextResponse) return opened;
  const { book } = opened;
  const t = uncut(book)[0];
  if (!t) return freshView(book);

  return withInk(book, "cut", `Sorting this ${sourceOf(t).kind} didn't finish. Nothing was changed, so you can try again.`, async (ask, charge) => {
    const cut = await cutTranscript(t, (prompt) => ask(cutSystem(t), prompt, { temperature: 0, maxTokens: 16000 }));
    const { error } = await book.db.rpc("save_entry_cut", {
      p_project_id: book.project.id, p_user_id: book.userId, p_transcript_id: t.id, p_entries: cut, p_target_words: targetWords(book), p_charge: charge(),
    });
    if (error) throw error;
  });
}
