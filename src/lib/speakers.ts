/**
 * Who said what (Kyle 2026-09-27). Transcription splits a recording into
 * Speaker 0 / Speaker 1…; the author labels each one at the transcript step
 * (the book's author, or someone else with a name and relationship). Every
 * later step reads the labels, so the interviewer never asks the author about
 * someone else's life and the writer never turns another person's story into
 * the author's first-person memory.
 *
 * Contract: a transcript with no speaker_map behaves exactly as before (every
 * word is the author's). Nothing here changes output for unlabeled projects.
 */

import type { Scan } from "@/lib/documents/scan";
import type { TranscriptSegment } from "@/types";

/**
 * "interviewer" is D.Scribe's own interviewer, T.H.E.O. (2026-11-28): his
 * lines are questions, never a person whose words go in the book. A human
 * interviewer in an uploaded recording is "other" like anyone else.
 */
export type SpeakerRole = "author" | "other" | "interviewer";

export interface SpeakerLabel {
  role: SpeakerRole;
  /** Display name for someone else ("Pastor Mike"). Unused for the author. */
  name?: string;
  /** Who they are to the author ("my pastor", "my grandmother"). */
  relationship?: string;
  /** Photos and scans only: which pages have been read and paid for. */
  scan?: Scan;
}

/** Keyed by the raw diarization label ("Speaker 0", "Author", "Interviewer"). */
export type SpeakerMap = Record<string, SpeakerLabel>;

export interface LabeledTranscript {
  full_text: string;
  segments: TranscriptSegment[] | null;
  speaker_map?: SpeakerMap | null;
}

export const THEO_NAME = "T.H.E.O.";
const THEO_RELATIONSHIP = "the D.Scribe interviewer";
const THEO_KEY = "Interviewer";

/** T.H.E.O.'s label on brainstorm transcripts saved from 2026-11-28 on. */
export const THEO_INTERVIEWER_LABEL: SpeakerLabel = { role: "interviewer", name: THEO_NAME, relationship: THEO_RELATIONSHIP };

/** Brainstorm sessions are saved with fixed labels; they never need asking. */
export const BRAINSTORM_SPEAKER_MAP: SpeakerMap = {
  Author: { role: "author" },
  Interviewer: THEO_INTERVIEWER_LABEL,
};

/**
 * Material an AI assistant wrote down for the author (ChatGPT's add_to_project
 * tool, 2026-11). It is the author's story (role "author", so the writer keeps
 * it in first person and never credits it to "ChatGPT"), but the WORDING is the
 * assistant's, so it must never teach D.Scribe the author's voice. The marker
 * is this raw segment label, not the label map: a relabel rebuilds the map,
 * while a full-text edit keeps each paragraph's raw speaker, so the label
 * survives both. Every voice reader goes through authorOnlyText /
 * voiceSourceText, which skip it.
 */
export const ASSISTANT_SPEAKER = "AI assistant";

export const ASSISTANT_SPEAKER_MAP: SpeakerMap = {
  [ASSISTANT_SPEAKER]: { role: "author" },
};

/**
 * A file the author wrote themselves (Word, PDF, text), 2026-12. Their own
 * words and voice, so role "author" everywhere. The raw label only marks that
 * there is no audio or clock behind it, and it survives edits.
 */
export const DOCUMENT_SPEAKER = "Your document";

export const DOCUMENT_SPEAKER_MAP: SpeakerMap = {
  [DOCUMENT_SPEAKER]: { role: "author" },
};

/** True when a transcript came from a document, not a recording. */
export function isDocument(t: { segments: Pick<TranscriptSegment, "speaker">[] | null } | null | undefined): boolean {
  return !!t?.segments?.length && t.segments.every((s) => s?.speaker === DOCUMENT_SPEAKER);
}

/** True when any segment was written by the author's AI assistant. */
export function hasAssistantText(t: Pick<LabeledTranscript, "segments">): boolean {
  return (t.segments ?? []).some((s) => s?.speaker === ASSISTANT_SPEAKER);
}

/**
 * True for T.H.E.O.'s entry in a brainstorm transcript's speaker_map. Matched
 * exactly (key "Interviewer", name "T.H.E.O.", relationship "the D.Scribe
 * interviewer"), whatever role is stored: transcripts saved before 2026-11-28
 * (and every one migration 031 backfilled) carry role "other". Read-time only;
 * nothing is rewritten in the database. A human interviewer under any other
 * name stays "other".
 */
export function isTheoInterviewer(key: string, label: SpeakerLabel | null | undefined): boolean {
  return !!label && key === THEO_KEY && label.name === THEO_NAME && label.relationship === THEO_RELATIONSHIP
    && (label.role === "other" || label.role === "interviewer");
}

/**
 * The label every reader should use for a raw speaker: T.H.E.O. becomes the
 * interviewer role, and a stray "interviewer" role on anyone else is read as
 * an ordinary other speaker (it keeps its name and stays credited).
 */
export function effectiveLabel(key: string, label: SpeakerLabel | null | undefined): SpeakerLabel | undefined {
  if (!label) return undefined;
  if (isTheoInterviewer(key, label)) return label.role === "interviewer" ? label : { ...label, role: "interviewer" };
  if (label.role === "interviewer") return { ...label, role: "other" };
  return label;
}

/** Effective label for a raw speaker in a transcript. */
export function labelOf(t: Pick<LabeledTranscript, "speaker_map">, key: string): SpeakerLabel | undefined {
  return effectiveLabel(key, t.speaker_map?.[key]);
}

function effectiveLabels(t: Pick<LabeledTranscript, "speaker_map">): SpeakerLabel[] {
  return Object.entries(t.speaker_map ?? {}).map(([k, l]) => effectiveLabel(k, l)).filter((l): l is SpeakerLabel => !!l);
}

/** True when a transcript is a T.H.E.O. brainstorm session (his questions are in it). */
export function hasInterviewer(t: Pick<LabeledTranscript, "speaker_map">): boolean {
  return isLabeled(t) && Object.entries(t.speaker_map!).some(([k, l]) => isTheoInterviewer(k, l));
}

export function isLabeled(t: Pick<LabeledTranscript, "speaker_map">): boolean {
  return !!t.speaker_map && Object.keys(t.speaker_map).length > 0;
}

/** Raw speaker labels in order of first appearance. */
export function speakersIn(segments: TranscriptSegment[] | null | undefined): string[] {
  const seen: string[] = [];
  for (const s of segments ?? []) if (s?.speaker && !seen.includes(s.speaker)) seen.push(s.speaker);
  return seen;
}

/** True when every speaker present in the segments has a label. */
export function allSpeakersLabeled(t: LabeledTranscript): boolean {
  if (!isLabeled(t)) return false;
  return speakersIn(t.segments).every((sp) => !!t.speaker_map![sp]);
}

/** Tag on T.H.E.O.'s lines in model input: a prompt, not a speaker. */
export const QUESTION_TAG = "[Question]";

/** Short tag used in model input: [Author], [Pastor Mike, my pastor], or [Question] for T.H.E.O. */
export function speakerTag(label: SpeakerLabel | undefined): string {
  if (!label || label.role === "author") return "[Author]";
  if (label.role === "interviewer") return QUESTION_TAG;
  const name = (label.name || "Another speaker").trim();
  return label.relationship ? `[${name}, ${label.relationship.trim()}]` : `[${name}]`;
}

export function displayName(label: SpeakerLabel | undefined): string {
  if (!label || label.role === "author") return "the author";
  if (label.role === "interviewer") return "the interviewer";
  return (label.name || "another speaker").trim();
}

const splitWords = (s: string) => s.split(/\s+/).filter(Boolean);

/**
 * Word ranges of each segment inside full_text. full_text is the segments'
 * text joined with whitespace, so segment i covers the next N words. Returns
 * null when the two don't line up (legacy rows, hand-edited text).
 */
function segmentWordRanges(t: LabeledTranscript): { start: number; end: number; speaker: string }[] | null {
  const segs = t.segments ?? [];
  if (!segs.length) return null;
  const ranges: { start: number; end: number; speaker: string }[] = [];
  let cursor = 0;
  for (const s of segs) {
    const n = splitWords(s.text ?? "").length;
    ranges.push({ start: cursor, end: cursor + n, speaker: s.speaker });
    cursor += n;
  }
  const words = splitWords(t.full_text);
  const total = words.length;
  if (cursor === total) return ranges;
  // Brainstorm sessions store full_text as "AUTHOR: ...\n\nINTERVIEWER: ..."
  // while each segment holds the bare message: one label word per segment.
  // Map those exactly (the label words belong to no segment, so they drop out
  // of tagged text) instead of letting the tags drift proportionally.
  if (hasInterviewer(t) && total === cursor + segs.length) {
    const exact: { start: number; end: number; speaker: string }[] = [];
    let pos = 0;
    for (const s of segs) {
      if (!/^(AUTHOR|INTERVIEWER):$/.test(words[pos] ?? "")) break;
      const n = splitWords(s.text ?? "").length;
      exact.push({ start: pos + 1, end: pos + 1 + n, speaker: s.speaker });
      pos += 1 + n;
    }
    if (exact.length === segs.length) return exact;
  }
  if (cursor === 0 || total === 0) return null;
  // full_text was edited apart from the segments (legacy rows): map each segment
  // onto full_text proportionally. Exact for one speaker; near a speaker change
  // the tag can land a few words early or late.
  const scale = total / cursor;
  return ranges.map((r, i) => ({
    start: Math.round(r.start * scale),
    end: i === ranges.length - 1 ? total : Math.round(r.end * scale),
    speaker: r.speaker,
  }));
}

/**
 * at every change of speaker. Unlabeled transcripts return the plain words
 * unchanged, which is byte-identical to what chunkTranscript produced before
 * labels existed.
 */
export function labeledRange(t: LabeledTranscript, startWord: number, wordCount: number): string {
  const words = splitWords(t.full_text);
  const plain = words.slice(startWord, startWord + wordCount).join(" ");
  if (!isLabeled(t)) return plain;
  const ranges = segmentWordRanges(t);
  if (!ranges) return plain;

  const out: string[] = [];
  let last: string | null = null;
  const end = startWord + wordCount;
  for (const r of ranges) {
    const from = Math.max(r.start, startWord);
    const to = Math.min(r.end, end);
    if (from >= to) continue;
    const tag = speakerTag(labelOf(t, r.speaker));
    if (tag !== last) {
      out.push(`${out.length ? "\n\n" : ""}${tag}: `);
      last = tag;
    } else {
      out.push(" ");
    }
    out.push(words.slice(from, to).join(" "));
  }
  return out.join("");
}

/** Whole transcript with speaker tags (or plain full_text when unlabeled). */
export function labeledText(t: LabeledTranscript): string {
  if (!isLabeled(t)) return t.full_text;
  return labeledRange(t, 0, splitWords(t.full_text).length);
}

/** Strip any [Tag]: prefixes a model may have copied into a quote. */
export function stripSpeakerTags(quote: string): string {
  return quote.replace(/\[[^\]\n]{1,80}\]:\s*/g, "").trim();
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

/**
 * Who owns a quote, found by locating it in the segments (deterministic: the
 * model is never trusted to name a speaker). Returns null when the transcript
 * is unlabeled or the quote can't be found.
 */
export function speakerOfQuote(t: LabeledTranscript, quote: string): SpeakerLabel | null {
  if (!isLabeled(t)) return null;
  const q = norm(stripSpeakerTags(quote));
  if (q.length < 8) return null;
  // Prefer a single segment containing the quote; fall back to the segment
  // holding the quote's opening words (quotes can straddle a segment break).
  const probe = q.split(" ").slice(0, 6).join(" ");
  let hit: TranscriptSegment | undefined;
  for (const s of t.segments ?? []) {
    const text = norm(s.text ?? "");
    if (text.includes(q)) { hit = s; break; }
    if (!hit && probe.length >= 8 && text.includes(probe)) hit = s;
  }
  return hit ? labelOf(t, hit.speaker) ?? null : null;
}

export interface QuoteOwnership {
  role: SpeakerRole | "mixed" | null;
  name: string | null;
}

/**
 * Owner of a key point from its supporting quotes: author, one other speaker,
 * or mixed. T.H.E.O.'s questions are never a source, so quotes that sit in his
 * lines are left out (and never produce an "interviewer" role, which the
 * key_points.speaker_role check constraint would reject).
 */
export function ownerOfQuotes(t: LabeledTranscript, quotes: string[]): QuoteOwnership {
  const owners = quotes.map((q) => speakerOfQuote(t, q)).filter((x): x is SpeakerLabel => !!x && x.role !== "interviewer");
  if (!owners.length) return { role: null, name: null };
  const keys = [...new Set(owners.map((o) => (o.role === "author" ? "author" : `other:${displayName(o)}`)))];
  if (keys.length > 1) return { role: "mixed", name: null };
  const o = owners[0];
  return o.role === "author" ? { role: "author", name: null } : { role: "other", name: displayName(o) };
}

/**
 * Text spoken by the author only, for the voice baseline. Unlabeled = everything,
 * except lines an AI assistant wrote down, which are never the author's voice.
 */
export function authorOnlyText(t: LabeledTranscript): string {
  if (hasAssistantText(t)) {
    return (t.segments ?? [])
      .filter((s) => s.speaker !== ASSISTANT_SPEAKER && (!isLabeled(t) || labelOf(t, s.speaker)?.role === "author"))
      .map((s) => s.text)
      .join("\n\n");
  }
  if (!isLabeled(t)) return t.full_text;
  return (t.segments ?? [])
    .filter((s) => labelOf(t, s.speaker)?.role === "author")
    .map((s) => s.text)
    .join("\n\n");
}

/** Model-facing rule, added only when a project has other speakers in it. */
export const OTHER_SPEAKERS_RULE = `SPEAKERS IN THE SOURCE: Lines tagged [Author] are the author's own words and experiences. Lines tagged with any other name belong to that person, not the author. Never present another speaker's experiences, memories or opinions as the author's own, and never ask the author about another speaker's life as if it were theirs. When using another speaker's words, quote and credit them ("As Pastor Mike put it, ..."), and ask the author for their own reaction or their own version.`;

/** True when a labeled transcript has anyone other than the author in it (T.H.E.O. doesn't count). */
export function hasOtherSpeakers(t: Pick<LabeledTranscript, "speaker_map">): boolean {
  return isLabeled(t) && effectiveLabels(t).some((l) => l.role === "other");
}

/**
 * Extra instruction for key-point extraction when a transcript contains other
 * speakers or T.H.E.O.'s questions. Empty for unlabeled or author-only
 * transcripts, so their prompt is unchanged.
 */
export function extractionSpeakerBlock(t: LabeledTranscript): string {
  const others = hasOtherSpeakers(t)
    ? `\n\nSPEAKERS: Each line is tagged with who said it. [Author] is the person writing this book; every other tag is someone else. Extract points from the whole conversation, but make each summary say who holds the view or lived the story when it isn't the author (e.g. "Pastor Mike describes..."). Copy supporting quotes verbatim WITHOUT the speaker tag.`
    : "";
  const questions = hasInterviewer(t)
    ? `\n\nQUESTIONS: Lines tagged ${QUESTION_TAG} are questions the author was asked while gathering material; they are not a speaker and not a person in the book. Never extract a point from a question, never quote one as support, and never name or describe whoever asked it. Take each point only from the author's own answers and summarise it as the author's own view. Copy supporting quotes verbatim from the author's lines, WITHOUT the tag.`
    : "";
  return others + questions;
}

/**
 * Speaker columns for a key point row, from where its quotes sit. Empty object
 * for unlabeled transcripts, so their insert is exactly what it was.
 */
export function keyPointSpeakerColumns(t: LabeledTranscript, quotes: string[]): { speaker_role?: string | null; speaker_name?: string | null } {
  if (!isLabeled(t)) return {};
  const owner = ownerOfQuotes(t, quotes);
  return { speaker_role: owner.role, speaker_name: owner.name };
}

/** Source text for model input across a project's transcripts (tagged where labeled). */
export function projectSourceText(transcripts: LabeledTranscript[]): string {
  return transcripts.map(labeledText).join("\n\n");
}

/** What keyPointForPrompt needs to know about the project's recordings. */
export interface KeyPointContext {
  /** Some transcript in the project is a T.H.E.O. brainstorm session. */
  hasInterviewer: boolean;
  /** Real other people in the project's recordings (never T.H.E.O.). */
  otherNames: string[];
  byId: Map<string, LabeledTranscript>;
}

export function keyPointContext(transcripts: (LabeledTranscript & { id?: string | null })[]): KeyPointContext {
  const byId = new Map<string, LabeledTranscript>();
  for (const t of transcripts) if (t.id) byId.set(t.id, t);
  return { hasInterviewer: transcripts.some(hasInterviewer), otherNames: otherSpeakerNames(transcripts), byId };
}

type PromptKeyPoint = {
  title: string;
  summary: string;
  speaker_role?: string | null;
  speaker_name?: string | null;
  transcript_id?: string | null;
  supporting_quotes?: string[] | null;
};

/**
 * Key point as the writer sees it: others' points say whose they are. Never
 * attributes anything to T.H.E.O.: key points analysed before 2026-11-28
 * stored him as an "other" speaker (or as half of a "mixed" point), and those
 * columns live on the key_points rows, so they are neutralised here at read
 * time. With context, a point from a brainstorm session is re-owned from its
 * quotes with his lines left out; failing that, a "mixed" point keeps its note
 * unless the project's only other voice is T.H.E.O. Projects with no
 * brainstorm transcript get exactly the old notes.
 */
export function keyPointForPrompt<T extends PromptKeyPoint>(kp: T, ctx?: KeyPointContext): T {
  let role = kp.speaker_role;
  let name = kp.speaker_name;
  if (ctx?.hasInterviewer && (role === "other" || role === "mixed")) {
    const t = kp.transcript_id ? ctx.byId.get(kp.transcript_id) : undefined;
    const owner = t && hasInterviewer(t) ? ownerOfQuotes(t, kp.supporting_quotes ?? []) : null;
    if (owner?.role) {
      role = owner.role;
      name = owner.name;
    } else if (role === "mixed" && ctx.otherNames.length === 0) {
      role = "author";
    }
  }
  if (role === "other" && name && name.trim() !== THEO_NAME) return { ...kp, summary: `${kp.summary} (This comes from ${name}, not the author.)` };
  if (role === "mixed") return { ...kp, summary: `${kp.summary} (Draws on the author and another speaker; keep who said what straight.)` };
  return kp;
}

/**
 * Text to learn the author's voice from: only their own lines when they've
 * labeled speakers and said enough (300+ words); otherwise everything, exactly
 * as before labels existed. A transcript holding AI-assistant lines never falls
 * back to full_text (that would hand the assistant's prose to the voice
 * baseline); it gives only the author's own lines, often "". T.H.E.O.'s questions
 * are never the author's voice, so a brainstorm session falls back to everything
 * except his lines.
 */
export function voiceSourceText(t: LabeledTranscript): string {
  const own = authorOnlyText(t);
  if (hasAssistantText(t)) return own;
  if (isLabeled(t) && own.split(/\s+/).filter(Boolean).length >= 300) return own;
  if (hasInterviewer(t)) {
    return (t.segments ?? []).filter((s) => labelOf(t, s.speaker)?.role !== "interviewer").map((s) => s.text).join("\n\n");
  }
  return t.full_text;
}

/** Speaker labelling is on (UI panel + analysis gate). Off = nothing changes. */
export function speakerLabelsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_SPEAKER_LABELS === "true";
}

/**
 * Labels not yet confirmed: flag on, the transcript has speaker segments
 * (pasted text has none), and nobody has confirmed them yet. A nudge only;
 * nothing is blocked on it (Kyle 9/28).
 */
export function needsSpeakerLabels(t: { segments: TranscriptSegment[] | null; speakers_confirmed_at?: string | null }): boolean {
  return speakerLabelsEnabled() && (t.segments?.length ?? 0) > 0 && !t.speakers_confirmed_at;
}

/** Names of the other people in a project's labeled recordings (never T.H.E.O.). */
export function otherSpeakerNames(transcripts: Pick<LabeledTranscript, "speaker_map">[]): string[] {
  const names = new Set<string>();
  for (const t of transcripts) {
    for (const l of effectiveLabels(t)) if (l.role === "other" && l.name) names.add(l.name.trim());
  }
  return [...names];
}

/**
 * Writing instruction placed at the END of the chapter prompt (closest to the
 * output), because the base prompt tells the writer the author IS the voice of
 * the source. Tested 9/27: with the rule only in the system prompt, Sonnet 5
 * still wrote another pastor's sermon as the author's first-person memories.
 * Empty when there are no other speakers, so unlabeled prompts are unchanged.
 */
export function speakerWritingBlock(names: string[]): string {
  if (!names.length) return "";
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `\n\nWHO SAID WHAT (this overrides the point-of-view rule above wherever they conflict): Some or all of the source material is ${who}'s words, not the author's. Lines tagged [Author] are the author's own. Everything tagged with another name belongs to that person. Still write in the author's first person, but as the author drawing on and responding to ${who}: credit their ideas, stories, scripture readings and claims to them by name ("${names[0]} puts it this way...", "I first heard ${names[0]} tell the story of..."). Never use "I" for anything ${who} did, saw, preached, taught, counted or lived through. If the source gives no personal story of the author's for a point, make the point through ${who}'s words and leave the author's personal experience out rather than inventing it.`;
}

/**
 * T.H.E.O.'s questions stay visible to the writer (an answer like "yes,
 * exactly" means nothing without its question), tagged [Question], with this
 * rule saying they are prompts and never a voice in the book.
 */
export const QUESTION_LINES_RULE = `QUESTION LINES IN THE SOURCE: Lines tagged ${QUESTION_TAG} are questions the author was asked while gathering material for this book. ${QUESTION_TAG} is not a speaker's name: a question line is not a person, not a voice in the book, and the rules for other speakers do not apply to it. Read it only to understand what the author's answer means. Never quote a question line, credit it, paraphrase it as something someone said, or mention it or whoever asked it.`;

/**
 * The book must never show how it was gathered (2026-11-28: chapters were
 * printing "When T.H.E.O. asked me where I wanted to begin..."). Placed at the
 * END of the user prompt, closest to the output, for the same reason as
 * speakerWritingBlock: a system-prompt-only rule lost to the source on 9/27.
 */
export const NO_INTERVIEW_MENTIONS_RULE = `NO INTERVIEW ON THE PAGE (this overrides every rule above wherever they conflict): The reader must never learn how this material was gathered. Never mention T.H.E.O. (also written THEO, or Theo when it means the interviewer), an interviewer, an interview, a conversation with an interviewer, D.Scribe, or AI. This is only about how this book was gathered: people, events and subjects from the author's own life and source material stay exactly as the other rules say (a job interview the author went through, a host or reporter who interviewed them and is named in the source, a real person called Theo, AI as something the author talks about). Write what the author said in their answers as the author's own thoughts and memories, never as "when asked", "someone asked me", "I was asked", "in our conversation" or "when we sat down to talk". If the interviewer made an observation, it may appear only where the author agreed with it in their own words, and then only as the author's own realisation; otherwise leave it out. Never invent anything to fill the gap. A key point, summary or note that names the interviewer is a prompt, not a person: keep only the author's side of it.`;

/**
 * The interviewer rules for the end of a chapter-writing prompt. Callers add
 * it only when T.H.E.O. was part of the material (a brainstorm transcript, or
 * answered Publisher-Ready interview questions), so every other prompt is
 * byte-identical to before.
 */
export function interviewRuleBlock(opts: { questionLines: boolean }): string {
  return `\n\n${opts.questionLines ? `${QUESTION_LINES_RULE}\n\n` : ""}${NO_INTERVIEW_MENTIONS_RULE}`;
}
