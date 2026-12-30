/** Loading a book of entries for its owner, and what the Analysis page gets to see. Server only. */
import { NextResponse } from "next/server";
import { bookCount, ENTRY_DEFAULTS, ENTRY_NOT_YET, entryBooksOn, isEntryBook } from "@/lib/book-format";
import { askClaudeWithUsage, type ClaudeUsage } from "@/lib/claude-lite";
import { isWritten, leftovers, spansText, type SourceSpan, type SourceTranscript } from "@/lib/entries/spans";
import { ideasOnShow, type EntryIdea } from "@/lib/entries/ideas";
import { findRepeats } from "@/lib/entries/repeats";
import type { EntrySource } from "@/lib/entries/sources";
import { inkCharge, releaseInkReservation, reserveInk, type InkOperation } from "@/lib/ink";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServerClient } from "@/lib/supabase";
import type { VoiceProfile } from "@/types";

type Db = ReturnType<typeof createServerClient>;
export type BookTranscript = SourceTranscript & { entries_cut_at: string | null; word_count: number | null; file_name: string | null };
export interface EntryRow { id: string; title: string; theme: string | null; chapter_number: number; status: string; entry_mode: string | null; source_spans: SourceSpan[] | null; kept_beside: string[] | null }
interface BookProject { id: string; title: string; audience: string; num_chapters: number; target_words_per_chapter: number; voice_profile: VoiceProfile | null; book_format: string; entry_mode: string; entry_feel: unknown; creative_freedom?: number | null; scripture_translation?: string | null }
export interface Book { db: Db; userId: string; project: BookProject; transcripts: BookTranscript[]; entries: EntryRow[]; ideas: EntryIdea[] }

export const targetWords = (b: Book) => b.project.target_words_per_chapter || ENTRY_DEFAULTS.words;

export async function loadBook(db: Db, userId: string, projectId: unknown): Promise<Book | NextResponse> {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  if (typeof projectId !== "string" || !projectId) return fail("project_id required", 400);
  const { data: project } = await db.from("projects").select("*").eq("id", projectId).eq("user_id", userId).single();
  if (!project) return fail("Project not found", 404);
  if (!isEntryBook(project)) return fail("This book is written in chapters.", 409);
  const [t, c, i, f] = await Promise.all([
    db.from("transcripts").select("id, audio_upload_id, full_text, segments, speaker_map, word_count, entries_cut_at").eq("project_id", projectId).order("created_at"),
    db.from("chapters").select("id, title, theme, chapter_number, status, entry_mode, source_spans, kept_beside").eq("project_id", projectId).gt("chapter_number", 0).order("chapter_number"),
    db.from("entry_ideas").select("*").eq("project_id", projectId).order("sort_order"),
    db.from("audio_uploads").select("id, file_name").eq("project_id", projectId),
  ]);
  if (t.error || c.error || i.error) {
    logger.error("entry book failed to load", { route: "/api/entries", userId, meta: { project_id: projectId }, error: t.error || c.error || i.error });
    return fail("Couldn't load your book. Try again.", 500);
  }
  // File names only label things; the book opens without them.
  const names = new Map(((f.data ?? []) as { id: string; file_name: string | null }[]).map((u) => [u.id, u.file_name]));
  const transcripts = ((t.data ?? []) as (BookTranscript & { audio_upload_id: string | null })[]).map((x) => ({ ...x, file_name: names.get(x.audio_upload_id ?? "") ?? null }));
  return { db, userId, project, transcripts, entries: c.data as EntryRow[], ideas: i.data as EntryIdea[] };
}

/** Rate limit, body and book for a signed-in POST/PATCH; the route itself checks who is asking. `model` = it reaches a paid model, so the switch must be on. */
export async function openBook(req: Request, userId: string, limit: { key: string; max: number; model?: boolean }): Promise<{ book: Book; body: Record<string, unknown> } | NextResponse> {
  if (limit.model && !entryBooksOn()) return NextResponse.json({ error: ENTRY_NOT_YET }, { status: 503 });
  const { allowed, retryAfterMs } = await checkRateLimit(userId, limit.key, limit.max);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait before trying again." }, { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const book = await loadBook(createServerClient(), userId, body?.project_id);
  return book instanceof NextResponse ? book : { book, body };
}

export const hasWords = (t: BookTranscript) => !!t.full_text?.trim() && (t.word_count ?? 1) > 0;
export const uncut = (b: Book) => b.transcripts.filter((t) => !t.entries_cut_at && hasWords(t));
export const sourceOf = (t: BookTranscript): EntrySource => ({ kind: isWritten(t) ? "document" : "recording", file: t.file_name });
export const spansOf = (b: Book): SourceSpan[] => b.entries.flatMap((e) => e.source_spans ?? []);

/** What the page shows. `words` null = nothing said yet, T.H.E.O. will write it. */
export interface EntryBookView {
  title: string;
  /** The author's own number. */
  set: number;
  /** What the book counts up to: that number, or what is there once it is more. */
  target: number;
  /** `from` null = not said or written by the author, or its source is gone. */
  entries: { id: string; title: string; theme: string | null; words: string | null; from: EntrySource | null }[];
  /** Pairs that look like the same prayer, waiting for the author to choose. */
  repeats: { first: string; second: string }[];
  /** Still open: not skipped, not talked through, not a prayer yet. None once the book has enough. */
  ideas: EntryIdea[];
  leftovers: { spans: SourceSpan[]; words: string }[];
  /** Recordings and documents that haven't been cut, in the order they will be. */
  waiting: EntrySource[];
  /** Prayers still without a theme, or places without an idea because none were ever asked for. */
  unsorted: number;
  suggested: boolean;
  voice_profile: VoiceProfile | null;
}

export function viewOf(b: Book): EntryBookView {
  const set = b.project.num_chapters || ENTRY_DEFAULTS.count;
  const entries = b.entries.map((e) => {
    const t = b.transcripts.find((x) => x.id === e.source_spans?.[0]?.transcript_id);
    return { id: e.id, title: e.title, theme: e.theme, words: e.source_spans ? spansText(e.source_spans) : null, from: t ? sourceOf(t) : null };
  });
  return {
    title: b.project.title,
    set,
    target: bookCount(set, entries.length),
    entries,
    repeats: findRepeats(entries.map((e, i) => ({ id: e.id, words: e.words, keptBeside: b.entries[i].kept_beside }))),
    ideas: ideasOnShow(set, entries.length, b.ideas),
    leftovers: leftovers(b.transcripts, spansOf(b)).map((spans) => ({ spans, words: spansText(spans) })),
    waiting: uncut(b).map(sourceOf),
    unsorted: b.entries.filter((e) => !e.theme).length,
    suggested: b.ideas.length > 0,
    voice_profile: b.project.voice_profile,
  };
}

/** The view after a change, read fresh. */
export async function freshView(b: Book): Promise<NextResponse> {
  const again = await loadBook(b.db, b.userId, b.project.id);
  return again instanceof NextResponse ? again : NextResponse.json(viewOf(again));
}

class OutOfInk extends Error {}
export type Ask = (system: string, prompt: string, options: { temperature: number; maxTokens: number }) => Promise<string>;

/**
 * Sorting costs what today's Analysis costs: the same hold before the first model
 * call, the same meter on what the calls used. `save` gets the charge to hand to
 * its database function, which keeps the work and takes the Ink in one step. So
 * nothing unsaved is ever charged, and whoever saves second is not charged at all.
 */
export async function withInk(b: Book, step: "cut" | "ideas", failed: string, work: (ask: Ask, charge: () => object | null) => Promise<void>): Promise<NextResponse> {
  const refused = await spendInk(b, { step, op: "analyze", failed, short: `${b.entries.length ? "What's already sorted is saved, and this" : "This"} part wasn't charged.` }, work);
  // Out here: it is saved and paid for by now, so a view that won't load must not say it isn't.
  return refused ?? freshView(b);
}

/** The hold, the calls and the charge, for any step. Null when it went well, else what to answer. */
export async function spendInk(b: Book, { step, op, failed, short }: { step: string; op: InkOperation; failed: string; short: string }, work: (ask: Ask, charge: () => object | null) => Promise<void>): Promise<NextResponse | null> {
  let hold: string | undefined;
  const used = { input_tokens: 0, output_tokens: 0 };
  const where = { route: `/api/entries/${step}`, userId: b.userId };
  try {
    await work(async (system, prompt, options) => {
      if (!hold) {
        const ink = await reserveInk(b.userId, op);
        if (!ink.allowed || !ink.reservationId) throw new OutOfInk(ink.reason);
        hold = ink.reservationId;
      }
      const { text, usage } = await askClaudeWithUsage(system, prompt, options);
      used.input_tokens += usage.input_tokens;
      used.output_tokens += usage.output_tokens;
      return text;
    }, () => (hold ? inkCharge(hold, op, "quality", used) : null));
    logger.info(`entry ${step}: ${used.input_tokens} in, ${used.output_tokens} out`, { ...where, meta: { project_id: b.project.id, ...used } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
    if (error instanceof OutOfInk || message.includes("Insufficient Ink")) {
      const why = error instanceof OutOfInk ? message : "This part needs more Ink than you have left. Top up to continue.";
      return NextResponse.json({ error: "out_of_ink", message: `${why} ${short}` }, { status: 402 });
    }
    logger.error(`entry ${step} failed`, { ...where, meta: { project_id: b.project.id }, error });
    return NextResponse.json({ error: failed }, { status: 502 });
  } finally {
    // Settled already: this does nothing. Anything else: the hold goes back.
    await releaseInkReservation(hold).catch((error) => logger.error("entry hold not released", { ...where, error }));
  }
  return null;
}
