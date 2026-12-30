/** Loading a book of entries for its owner, and what the Analysis page gets to see. Server only. */
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ENTRY_DEFAULTS, ENTRY_NOT_YET, entryBooksOn, isEntryBook } from "@/lib/book-format";
import type { ClaudeUsage } from "@/lib/claude-lite";
import { leftovers, spansText, type SourceSpan, type SourceTranscript } from "@/lib/entries/spans";
import { isOpen, type EntryIdea } from "@/lib/entries/ideas";
import { logger } from "@/lib/logger";
import { checkRateLimit } from "@/lib/rate-limit";
import { createServerClient } from "@/lib/supabase";
import type { VoiceProfile } from "@/types";

type Db = ReturnType<typeof createServerClient>;
export type BookTranscript = SourceTranscript & { entries_cut_at: string | null; word_count: number | null };
export interface EntryRow { id: string; title: string; theme: string | null; chapter_number: number; source_spans: SourceSpan[] | null }
interface BookProject { id: string; title: string; audience: string; num_chapters: number; target_words_per_chapter: number; voice_profile: VoiceProfile | null; book_format: string }
export interface Book { db: Db; userId: string; project: BookProject; transcripts: BookTranscript[]; entries: EntryRow[]; ideas: EntryIdea[] }

export const targetWords = (b: Book) => b.project.target_words_per_chapter || ENTRY_DEFAULTS.words;

export async function loadBook(db: Db, userId: string, projectId: unknown): Promise<Book | NextResponse> {
  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
  if (typeof projectId !== "string" || !projectId) return fail("project_id required", 400);
  const { data: project } = await db.from("projects").select("*").eq("id", projectId).eq("user_id", userId).single();
  if (!project) return fail("Project not found", 404);
  if (!isEntryBook(project)) return fail("This book is written in chapters.", 409);
  const [t, c, i] = await Promise.all([
    db.from("transcripts").select("id, full_text, segments, speaker_map, word_count, entries_cut_at").eq("project_id", projectId).order("created_at"),
    db.from("chapters").select("id, title, theme, chapter_number, source_spans").eq("project_id", projectId).gt("chapter_number", 0).order("chapter_number"),
    db.from("entry_ideas").select("*").eq("project_id", projectId).order("sort_order"),
  ]);
  if (t.error || c.error || i.error) {
    logger.error("entry book failed to load", { route: "/api/entries", userId, meta: { project_id: projectId }, error: t.error || c.error || i.error });
    return fail("Couldn't load your book. Try again.", 500);
  }
  return { db, userId, project, transcripts: t.data as BookTranscript[], entries: c.data as EntryRow[], ideas: i.data as EntryIdea[] };
}

/** Sign-in, rate limit, body and book for a POST/PATCH. `model` = it reaches a paid model, so the switch must be on. */
export async function openBook(req: Request, limit: { key: string; max: number; model?: boolean }): Promise<{ book: Book; body: Record<string, unknown> } | NextResponse> {
  const { user, error } = await requireAuth();
  if (error) return error;
  if (limit.model && !entryBooksOn()) return NextResponse.json({ error: ENTRY_NOT_YET }, { status: 503 });
  const { allowed, retryAfterMs } = await checkRateLimit(user.id, limit.key, limit.max);
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait before trying again." }, { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const book = await loadBook(createServerClient(), user.id, body?.project_id);
  return book instanceof NextResponse ? book : { book, body };
}

export const hasWords = (t: BookTranscript) => !!t.full_text?.trim() && (t.word_count ?? 1) > 0;
export const uncut = (b: Book) => b.transcripts.filter((t) => !t.entries_cut_at && hasWords(t));
export const spansOf = (b: Book): SourceSpan[] => b.entries.flatMap((e) => e.source_spans ?? []);

/** What the page shows. `words` null = nothing said yet, T.H.E.O. will write it. */
export interface EntryBookView {
  title: string;
  target: number;
  entries: { id: string; title: string; theme: string | null; words: string | null }[];
  /** Still open: not skipped, not talked through, not a prayer yet. */
  ideas: EntryIdea[];
  leftovers: { spans: SourceSpan[]; words: string }[];
  /** Recordings with words that haven't been cut. */
  uncut: number;
  /** Prayers still without a theme, or places without an idea because none were ever asked for. */
  unsorted: number;
  suggested: boolean;
  voice_profile: VoiceProfile | null;
}

export function viewOf(b: Book): EntryBookView {
  return {
    title: b.project.title,
    target: b.project.num_chapters || ENTRY_DEFAULTS.count,
    entries: b.entries.map((e) => ({ id: e.id, title: e.title, theme: e.theme, words: e.source_spans ? spansText(e.source_spans) : null })),
    ideas: b.ideas.filter(isOpen),
    leftovers: leftovers(b.transcripts, spansOf(b)).map((spans) => ({ spans, words: spansText(spans) })),
    uncut: uncut(b).length,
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

/** No Ink is charged here yet: the price isn't ruled. The tokens are logged so it can be. */
export function logUsage(step: "cut" | "ideas", b: Book, usage: ClaudeUsage, extra: Record<string, unknown> = {}) {
  logger.info(`entry ${step}: ${usage.input_tokens} in, ${usage.output_tokens} out`, { route: `/api/entries/${step}`, userId: b.userId, meta: { project_id: b.project.id, ...usage, ...extra } });
}
