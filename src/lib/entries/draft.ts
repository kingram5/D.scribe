/**
 * First draft of a book of prayers: which text each prayer should have, and which
 * ones T.H.E.O. still has to write. Pure.
 *
 * A prayer's text is a normal version, so the editor and version history work. The
 * ones made here are stamped with how they were made and from which words. A newest
 * version without a stamp is the author's own edit: never replaced on its own.
 */
import { readLines, sentences, spansText, unitsOf, type SourceSpan, type SourceTranscript, type Unit } from "@/lib/entries/spans";

export type EntryMode = "keep" | "improve";
/** Their own words untouched, their words tightened, or nothing said yet. */
export type EntryHow = "as_is" | "improved" | "written";
export interface EntryStamp { how: EntryHow; source: string | null; feel?: EntryFeel; reused?: true }
export interface EntryVersion { version: number; content: string; stamp: EntryStamp | null }
export interface EntryFeel { tones: string[]; notes: string[]; agreed: boolean; samples: string[] }

export const isMode = (v: unknown): v is EntryMode => v === "keep" || v === "improve";
export const TONES = ["Shorter", "Plainer", "Warmer"] as const;
export const FIRST = 3;

export function readFeel(v: unknown): EntryFeel {
  const f = (v ?? {}) as Partial<Record<keyof EntryFeel, unknown>>;
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
  return { tones: list(f.tones), notes: list(f.notes), agreed: f.agreed === true, samples: list(f.samples) };
}

/** What a stored version says about how it was made. Anything unknown counts as the author's. */
export function readStamp(params: unknown): EntryStamp | null {
  const s = (params as { entry?: Partial<EntryStamp> } | null)?.entry;
  return s && (s.how === "as_is" || s.how === "improved" || s.how === "written") ? { how: s.how, source: typeof s.source === "string" ? s.source : null } : null;
}

export interface DraftRow { id: string; title: string; theme: string | null; status: string; entry_mode: string | null; source_spans: SourceSpan[] | null }
export interface DraftEntry {
  id: string; title: string; theme: string | null;
  /** Null = nothing said yet, so there is nothing to keep or improve. */
  mode: EntryMode | null;
  how: EntryHow;
  /** The author's own words, exactly. */
  own: string | null;
  /** The text in the book now. */
  text: string | null;
  /** The text is what the choice asks for, or the author's own edit. */
  done: boolean;
  edited: boolean;
  version: number;
  /** An earlier version that is what the choice asks for: their words, or a rewrite of the same words. Free. */
  ready: string | null;
}

/** `versions` newest first. */
export function draftEntry(row: DraftRow, bookMode: EntryMode, versions: EntryVersion[]): DraftEntry {
  const own = row.source_spans ? spansText(row.source_spans) : null;
  const mode = own === null ? null : isMode(row.entry_mode) ? row.entry_mode : bookMode;
  const how: EntryHow = mode === null ? "written" : mode === "keep" ? "as_is" : "improved";
  const now = versions[0];
  const fits = (v: EntryVersion | undefined) => !!v?.content.trim() && v.stamp?.how === how && (how === "written" || (v.stamp.source === own && (how !== "as_is" || v.content === own)));
  const edited = row.status === "edited" && !!now?.content.trim() && !now.stamp;
  const done = edited || fits(now);
  return {
    id: row.id, title: row.title, theme: row.theme, mode, how, own, text: now?.content || null, done, edited, version: now?.version ?? 0,
    ready: done ? null : how === "as_is" ? own : (versions.find(fits)?.content ?? null),
  };
}

/** Prayers a model still has to write, in reading order. */
export const toWrite = (list: DraftEntry[]) => list.filter((e) => !e.done && !e.ready && e.how !== "as_is");
/** The first ones, while the author is still settling the feel. One switched to "as is" is no example any more. */
export const samplesOf = (list: DraftEntry[], feel: EntryFeel) => list.filter((e) => feel.samples.includes(e.id) && e.how !== "as_is" && e.done);

/** A mix of improved and written when there are both, in reading order. */
export function pickFirst(todo: DraftEntry[], n: number): DraftEntry[] {
  const [a, b] = [todo.filter((e) => e.how === "written"), todo.filter((e) => e.how === "improved")];
  const mixed: DraftEntry[] = [];
  for (let i = 0; mixed.length < Math.min(n, todo.length); i++) mixed.push(...[a[i], b[i]].filter((e) => !!e));
  const chosen = new Set(mixed.slice(0, n));
  return todo.filter((e) => chosen.has(e));
}

const MAX_BATCH = 8;
const MAX_BATCH_WORDS = 2400;
export const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;
/** About how long it will come out: their own length, or the length set for the book. */
export const expectedWords = (e: DraftEntry, target: number) => (e.own === null ? target : countWords(e.own));

/** As many as fit in one model call, at least one. */
export function takeBatch(list: DraftEntry[], target: number): DraftEntry[] {
  const out: DraftEntry[] = [];
  let words = 0;
  for (const e of list) {
    words += expectedWords(e, target);
    if (out.length && (out.length >= MAX_BATCH || words > MAX_BATCH_WORDS)) break;
    out.push(e);
  }
  return out;
}

/** What the next press writes: the rest of the first 3, or once those feel right everything that's left. */
export function nextUp(list: DraftEntry[], feel: EntryFeel): DraftEntry[] {
  const todo = toWrite(list);
  return feel.agreed ? todo : pickFirst(todo, Math.max(0, FIRST - samplesOf(list, feel).length));
}

const unitCache = new WeakMap<SourceTranscript, Unit[]>();
const unitsIn = (t: SourceTranscript): Unit[] => unitCache.get(t) ?? (unitCache.set(t, unitsOf(readLines(t))), unitCache.get(t)!);

interface Piece { at: number; from: number; to: number }
/** A prayer's words sentence by sentence. A recording is stored in breaths, so one sentence
 *  can run over several spans; the pieces are the same ones the leftover words are counted
 *  in, so nothing taken off can fall in between. */
function sentencePieces(transcripts: SourceTranscript[], spans: SourceSpan[]): Piece[][] {
  const out: Piece[][] = [];
  let open = false;
  spans.forEach((s, at) => {
    if (s.head) return;
    const t = transcripts.find((x) => x.id === s.transcript_id);
    const units = (t ? unitsIn(t) : [])
      .filter((u) => u.seg === s.seg && u.start >= s.start && u.end <= s.end && s.text.slice(u.start - s.start, u.end - s.start) === u.text)
      .map((u): [number, number] => [u.start - s.start, u.end - s.start]);
    if (s.br) open = false;
    for (const [from, to] of units.length ? units : sentences(s.text)) {
      if (open) out[out.length - 1].push({ at, from, to });
      else out.push([{ at, from, to }]);
      open = !/[.!?\u2026]+["'\u201d\u2019)\]]*$/.test(s.text.slice(from, to)) && !s.text.slice(to).startsWith("\n");
    }
  });
  return out;
}

/** The prayer without its first or last sentence, or null when only one is left. The sentence
 *  goes back to the leftover words because no prayer holds it any more. */
export function trimSpans(transcripts: SourceTranscript[], spans: SourceSpan[], end: "first" | "last"): SourceSpan[] | null {
  const all = sentencePieces(transcripts, spans);
  if (all.length < 2) return null;
  const kept = (end === "first" ? all.slice(1) : all.slice(0, -1)).flat();
  let opened = false;
  return spans.flatMap((s, at): SourceSpan[] => {
    if (s.head) return [s];
    const mine = kept.filter((p) => p.at === at);
    if (!mine.length) return [];
    // What isn't cut off keeps its exact characters, white space at the untouched end included.
    const from = end === "first" ? mine[0].from : 0;
    const to = end === "last" ? mine[mine.length - 1].to : s.text.length;
    const { br, ...rest } = s;
    const first = !opened;
    opened = true;
    return [{ ...rest, start: s.start + from, end: s.start + to, text: s.text.slice(from, to), ...(br && !first ? { br } : {}) }];
  });
}

/** The sentences `trimSpans` would take off, to show before one goes. Null when there is only one. */
export function edgesOf(transcripts: SourceTranscript[], spans: SourceSpan[]): { first: string; last: string } | null {
  const all = sentencePieces(transcripts, spans);
  if (all.length < 2) return null;
  const say = (p: Piece[]) => p.map((x) => spans[x.at].text.slice(x.from, x.to)).join(" ");
  return { first: say(all[0]), last: say(all[all.length - 1]) };
}
