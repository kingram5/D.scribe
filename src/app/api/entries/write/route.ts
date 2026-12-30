import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { creativeFreedomToTemp } from "@/lib/claude-lite";
import { countWords, expectedWords, nextUp, samplesOf, takeBatch, TONES, type DraftEntry, type EntryFeel } from "@/lib/entries/draft";
import { freshDraft, loadDraft, saveTexts } from "@/lib/entries/draft-server";
import { ENTRY_WRITE_OP } from "@/lib/entries/price";
import { openBook, spendInk, targetWords, type Book } from "@/lib/entries/server";
import { readWritten, writePrompt, writeSystem } from "@/lib/entries/write";
import { verifiedEnrichments } from "@/lib/enrichment-policy";
import { findInterviewMentions, mentionOptionsFor } from "@/lib/interview-guard";
import { logger } from "@/lib/logger";
import { hasInterviewer, NO_INTERVIEW_MENTIONS_RULE } from "@/lib/speakers";
import { loadStyleMemory, styleMemoryPromptBlock } from "@/lib/style-memory";
import { loadVoiceDialsBlock } from "@/lib/voice-dials-store";
import type { Enrichment } from "@/types";

export const maxDuration = 300;

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** The verses the author switched on, checked against their saved source like a chapter's. Scripture only. */
async function chosenVerses(b: Book, ids: string[]): Promise<Enrichment[]> {
  const [e, r] = await Promise.all([
    b.db.from("enrichments").select("*").in("chapter_id", ids).eq("included", true),
    b.db.from("research_items").select("text, attribution, source_title, source_url").eq("project_id", b.project.id).eq("user_id", b.userId).eq("status", "active"),
  ]);
  if (e.error || r.error) throw e.error || r.error;
  return (verifiedEnrichments(e.data ?? [], r.data ?? []) as Enrichment[]).filter((x) => x.source_type === "scripture");
}

// POST /api/entries/write { project_id, ... }: one model call, one batch, saved and charged together.
//   nothing else            the next ones: the first 3, and once those are agreed the rest, a batch a call
//   redo: true, tones, note the first ones again, the way the author asks
//   id, note?               one prayer again, or one added later on its own
// The page calls again while any are `left`. A prayer kept as is never gets here.
export async function POST(req: NextRequest) {
  const { user, error: authError } = await requireAuth();
  if (authError) return authError;
  const opened = await openBook(req, user.id, { key: "entry-write", max: 30, model: true });
  if (opened instanceof NextResponse) return opened;
  const { book, body } = opened;
  const draft = await loadDraft(book);
  if (draft instanceof NextResponse) return draft;
  const target = targetWords(book);
  const note = typeof body.note === "string" ? body.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";

  let feel: EntryFeel = draft.feel;
  let picked: DraftEntry[];
  if (body.id !== undefined) {
    const one = draft.entries.find((e) => e.id === body.id);
    if (!one) return refuse("Your book changed in another window. Reload to see it as it stands now.", 409);
    if (one.how === "as_is") return refuse("This one is kept exactly as is. Switch it to Improve first.", 409);
    picked = [one];
    // Asked of this prayer only: not remembered for the others.
    if (note) feel = { ...feel, notes: [...feel.notes, note] };
  } else if (body.redo === true) {
    picked = samplesOf(draft.entries, draft.feel);
    if (!picked.length || draft.feel.agreed) return freshDraft(book);
    const tones = Array.isArray(body.tones) ? TONES.filter((t) => (body.tones as unknown[]).includes(t)) : [];
    feel = { ...feel, tones, notes: note ? [...feel.notes, note].slice(-6) : feel.notes };
  } else {
    picked = takeBatch(nextUp(draft.entries, draft.feel), target);
    if (!picked.length) return freshDraft(book);
  }

  const refused = await spendInk(book, {
    step: "write", op: ENTRY_WRITE_OP,
    failed: "The writing didn't finish. Nothing was changed and nothing was charged, so you can try again.",
    short: "Everything written so far is saved, and this part wasn't charged.",
  }, async (ask, charge) => {
    const [memory, dials, verses] = await Promise.all([loadStyleMemory(user.id), loadVoiceDialsBlock(user.id), chosenVerses(book, picked.map((e) => e.id))]);
    const jobs = picked.map((entry) => ({ entry, verses: verses.filter((v) => v.chapter_id === entry.id) }));
    const freedom = book.project.creative_freedom ?? 50;
    const again = body.redo === true || body.id !== undefined;
    const examples = draft.feel.agreed ? samplesOf(draft.entries, draft.feel).filter((e) => !picked.includes(e)).slice(0, 3) : [];
    const reply = await ask(
      writeSystem(book.project.voice_profile, styleMemoryPromptBlock(memory) + dials + (book.transcripts.some(hasInterviewer) ? `\n\n${NO_INTERVIEW_MENTIONS_RULE}` : "")),
      writePrompt({ title: book.project.title, audience: book.project.audience, target, freedom, feel, jobs, examples, again }),
      { temperature: creativeFreedomToTemp(freedom), maxTokens: Math.min(16000, 1000 + Math.ceil(picked.reduce((n, e) => n + expectedWords(e, target), 0) * 3)) },
    );
    const mentions = mentionOptionsFor(book.transcripts);
    // One that slips T.H.E.O. onto the page is left out, not charged, and written again next time.
    const texts = [...readWritten(reply, jobs, target)]
      .filter(([, content]) => !findInterviewMentions(content, mentions).length)
      .map(([i, content]) => ({ entry: picked[i], content, stamp: { feel: { ...feel, samples: [] } } }));
    if (!texts.length) throw new Error("no usable prayer in the reply");
    const saved = await saveTexts(book, texts, { ...charge(), asked: picked.length });
    logger.info(`prayers written: ${saved} of ${picked.length}`, { route: "/api/entries/write", userId: user.id, meta: { project_id: book.project.id, words: texts.reduce((n, t) => n + countWords(t.content), 0) } });
    if (!saved || draft.feel.agreed || body.id !== undefined) return;
    // Remember which ones were first and what was asked. The texts are safe already, so this only logs.
    const samples = [...new Set([...draft.feel.samples, ...texts.map((t) => t.entry.id)])];
    const { error } = await book.db.from("projects").update({ entry_feel: { ...feel, samples } }).eq("id", book.project.id).eq("user_id", book.userId);
    if (error) logger.error("the feel of the first prayers was not saved", { route: "/api/entries/write", userId: user.id, meta: { project_id: book.project.id }, error });
  });
  return refused ?? freshDraft(book);
}
