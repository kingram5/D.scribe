/**
 * The author's own words, by position. Pure.
 *
 * A prayer is a list of spans over the author's turns. The model only ever
 * chooses between numbered sentences (units); the text is copied here, from the
 * transcript, so it can never be reworded. Positions are inside one segment,
 * because full_text carries speaker labels in T.H.E.O. talks and is re-joined
 * when a transcript is edited.
 */
import { ASSISTANT_SPEAKER, displayName, isDocument, isLabeled, labelOf, type LabeledTranscript } from "@/lib/speakers";

export interface SourceSpan {
  transcript_id: string;
  /** Index into the transcript's segments; -1 = positions in full_text (no segments). */
  seg: number;
  start: number;
  end: number;
  /** Copied by the server when it cut. A prayer keeps it if the transcript changes later. */
  text: string;
  /** Starts a new paragraph: someone else spoke, or there was a real break before it. */
  br?: boolean;
  /** The heading the author typed above this prayer. It gave the title, so it is
   *  kept here (never a leftover word) but is not part of the prayer's words. */
  head?: boolean;
}

export interface Unit { seg: number; start: number; end: number; text: string }
/** The transcript in order: the author's sentences, and what anyone else said (never copied). */
export type Line = { unit: Unit } | { who: string; said: string };
export type SourceTranscript = LabeledTranscript & { id: string };

/** Typed, not spoken: a Word, PDF or text file, or what an AI assistant wrote down for them. */
export const isWritten = (t: SourceTranscript): boolean =>
  isDocument(t) || (!!t.segments?.length && t.segments.every((s) => s?.speaker === ASSISTANT_SPEAKER));

const MAX_UNIT_WORDS = 45;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Sentence positions in a text. Everything that isn't white space is in exactly one. */
export function sentences(text: string): [number, number][] {
  const out: [number, number][] = [];
  const add = (from: number, to: number) => {
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    if (from === to) return;
    // Speech without full stops: break at commas, or anywhere if there are none.
    if (words(text.slice(from, to)) > MAX_UNIT_WORDS) {
      const cut = breakPoint(text, from, to);
      if (cut > from && cut < to) { add(from, cut); add(cut, to); return; }
    }
    out.push([from, to]);
  };
  let from = 0;
  for (const m of text.matchAll(/[.!?\u2026]+["'\u201d\u2019)\]]*(?=\s)|\n+/g)) {
    const end = m.index + m[0].length;
    add(from, end);
    from = end;
  }
  add(from, text.length);
  return out;
}

function breakPoint(text: string, from: number, to: number): number {
  let n = 0;
  let comma = -1;
  for (const m of text.slice(from, to).matchAll(/\S+/g)) {
    n++;
    const end = from + m.index + m[0].length;
    if (/[,;:\u2014-]$/.test(m[0]) && n >= 8) comma = end;
    if (n >= MAX_UNIT_WORDS - 5) return comma > 0 ? comma : end;
  }
  return to;
}

export function readLines(t: SourceTranscript): Line[] {
  const segments = (t.segments ?? []).some((s) => s?.text?.trim()) ? t.segments! : null;
  if (!segments) return sentences(t.full_text ?? "").map(([start, end]) => ({ unit: { seg: -1, start, end, text: t.full_text.slice(start, end) } }));
  const labeled = isLabeled(t);
  return segments.flatMap((s, seg): Line[] => {
    const text = s?.text ?? "";
    const label = labeled ? labelOf(t, s.speaker) : undefined;
    if (label && label.role !== "author") {
      return text.trim() ? [{ who: label.role === "interviewer" ? "T.H.E.O." : displayName(label), said: text.trim() }] : [];
    }
    return sentences(text).map(([start, end]) => ({ unit: { seg, start, end, text: text.slice(start, end) } }));
  });
}

export const unitsOf = (lines: Line[]): Unit[] => lines.flatMap((l) => ("unit" in l ? [l.unit] : []));

const textAt = (t: SourceTranscript, seg: number): string => (seg < 0 ? t.full_text : t.segments?.[seg]?.text) ?? "";

/** Copy a run of units out of the transcript. Neighbours in one turn become one
 *  span, white space between them included. */
export function copySpans(t: SourceTranscript, all: Unit[], picked: number[]): SourceSpan[] {
  const out: (SourceSpan & { last: number })[] = [];
  for (const i of [...new Set(picked)].sort((a, b) => a - b)) {
    const u = all[i];
    const prev = out[out.length - 1];
    if (prev && prev.last === i - 1 && prev.seg === u.seg) { prev.end = u.end; prev.last = i; }
    else out.push({ transcript_id: t.id, seg: u.seg, start: u.start, end: u.end, text: "", last: i });
  }
  return out.map(({ last: _last, ...s }, i) => ({
    ...s,
    text: textAt(t, s.seg).slice(s.start, s.end),
    ...(i > 0 && startsParagraph(t, out[i - 1], s) ? { br: true } : {}),
  }));
}

/** Transcription starts a new segment at every short pause, often mid-sentence. That is not a paragraph. */
function startsParagraph(t: SourceTranscript, a: SourceSpan, b: SourceSpan): boolean {
  if (a.seg === b.seg) return textAt(t, a.seg).slice(a.end, b.start).includes("\n");
  const segs = t.segments ?? [];
  if (segs.slice(a.seg + 1, b.seg).some((s) => s?.speaker !== segs[a.seg].speaker && s?.text?.trim())) return true;
  const [end, start] = [segs[a.seg]?.end, segs[b.seg]?.start];
  return !(end > 0) || !(start - end < 2);
}

/** A prayer's own words, exactly as they were said or written. */
export const spansText = (spans: SourceSpan[]): string =>
  spans.filter((s) => !s.head).map((s, i, own) => (i === 0 ? "" : s.br || own[i - 1].transcript_id !== s.transcript_id ? "\n\n" : " ") + s.text).join("");

/** These units are one or more whole lines, the way a heading is typed. */
export function wholeLines(t: SourceTranscript, all: Unit[], picked: number[]): boolean {
  const [a, b] = [all[picked[0]], all[picked[picked.length - 1]]];
  return /(^|\n)\s*$/.test(textAt(t, a.seg).slice(0, a.start)) && /^[^\S\n]*(\n|$)/.test(textAt(t, b.seg).slice(b.end));
}

/** A typed heading as a title: without its list number or the marks a text file uses for a heading. */
export const headingTitle = (text: string): string =>
  text.replace(/\s+/g, " ").replace(/^[\s#*_]+|[\s*_:]+$/g, "").replace(/^\d+\s*[.)]\s*/, "").replace(/^[\s*_]+/, "");

/** A short line standing alone between blank lines, with no full stop, that doesn't open a
 *  prayer. Only for words the model already left out, where there is nobody to ask. */
function isHeadingLine(t: SourceTranscript, seg: number): boolean {
  const text = textAt(t, seg).trim();
  return isWritten(t) && !!t.segments?.[seg + 1] && !text.includes("\n") && words(text) <= 12 && /[\p{L}\p{N}*_)]$/u.test(text)
    && /\p{L}/u.test(text) && !/^(dear|lord|father|god|jesus|holy|heavenly|almighty|amen)\b/i.test(text);
}

/** Leftover words made into a prayer again: a heading on top is its title, not its first line. */
export function takeHeading(transcripts: SourceTranscript[], spans: SourceSpan[]): { title: string; spans: SourceSpan[] } {
  const [first, ...rest] = spans;
  const t = transcripts.find((x) => x.id === first.transcript_id);
  if (!t || !rest.length || !isHeadingLine(t, first.seg) || first.text !== textAt(t, first.seg).trim()) return { title: "", spans };
  const { br: _br, ...body } = rest[0];
  return { title: headingTitle(first.text), spans: [{ ...first, head: true }, body, ...rest.slice(1)] };
}

/** Which of a transcript's units are already in a prayer. */
export function usedUnits(t: SourceTranscript, all: Unit[], spans: SourceSpan[]): Set<number> {
  const used = new Set<number>();
  for (const s of spans) {
    if (s.transcript_id !== t.id) continue;
    const reads = (seg: number) => textAt(t, seg).slice(s.start, s.end) === s.text;
    // A photographed page read after the cut goes in before the later pages and moves their paragraphs down.
    const moved = !reads(s.seg) && t.segments?.some((x) => x?.page) ? t.segments.findIndex((_, i) => i > s.seg && reads(i)) : -1;
    const seg = moved < 0 ? s.seg : moved;
    const same = reads(seg);
    all.forEach((u, i) => {
      if (u.seg !== seg) return;
      // The transcript was edited after the cut: a sentence that still reads the
      // same is in the prayer; a changed one shows as leftover, never vanishes.
      if (same ? u.start < s.end && u.end > s.start : s.text.includes(u.text)) used.add(i);
    });
  }
  return used;
}

/** Words in no prayer, one block per unbroken stretch, and a new one at a typed heading. Only sources already cut. */
export function leftovers(transcripts: (SourceTranscript & { entries_cut_at?: string | null })[], spans: SourceSpan[]): SourceSpan[][] {
  return transcripts.filter((t) => t.entries_cut_at).flatMap((t) => {
    const all = unitsOf(readLines(t));
    const used = usedUnits(t, all, spans);
    const blocks: number[][] = [];
    all.forEach((_, i) => {
      if (used.has(i)) return;
      const last = blocks[blocks.length - 1];
      const newHeading = i > 0 && all[i].seg !== all[i - 1].seg && isHeadingLine(t, all[i].seg) && !isHeadingLine(t, all[i - 1].seg);
      if (last && last[last.length - 1] === i - 1 && !newHeading) last.push(i);
      else blocks.push([i]);
    });
    return blocks.map((b) => copySpans(t, all, b));
  });
}

/** The same stretch of one transcript as it is now, or null if it changed or is in a prayer.
 *  What the browser sends only says where to look; the words come from the transcript. */
export function recopy(transcripts: SourceTranscript[], asked: unknown, taken: SourceSpan[]): SourceSpan[] | null {
  if (!Array.isArray(asked) || asked.length === 0 || asked.length > 500) return null;
  const spans = asked as Partial<SourceSpan>[];
  const t = transcripts.find((x) => x.id === spans[0]?.transcript_id);
  if (!t || !spans.every((a) => a?.transcript_id === t.id && Number.isInteger(a.start) && Number.isInteger(a.end))) return null;
  const all = unitsOf(readLines(t));
  const used = usedUnits(t, all, taken);
  const inside = all.flatMap((u, i) => (spans.some((a) => u.seg === a.seg && u.start >= a.start! && u.end <= a.end!) ? [i] : []));
  if (inside.some((i) => used.has(i))) return null;
  const copy = copySpans(t, all, inside);
  return copy.length === spans.length && copy.every((c, i) => c.text === spans[i].text) ? copy : null;
}
