/**
 * Safety net for the T.H.E.O. self-reference bug (2026-11-28). Chapters were
 * printing lines like "When T.H.E.O. asked me where I wanted to begin..." A
 * published book must never mention the interviewer, an interview, D.Scribe
 * or AI. The prompt rule (NO_INTERVIEW_MENTIONS_RULE) prevents most of it;
 * this scans the finished chapter and rewrites ONLY the paragraphs that still
 * slip, with one fast-model call per chapter (one retry), leaving every other
 * byte of the chapter untouched.
 *
 * The repair is our bug, so it is never billed to the author's Ink: usage and
 * cost go to the logger instead. It never fails a generation: any error keeps
 * the text as it was and logs.
 */

import { askClaudeWithUsage, cleanJsonLite, type ClaudeUsage } from "@/lib/claude-lite";
import { logger } from "@/lib/logger";
import { sanitizeGenerated } from "@/lib/sanitize-output";
import { NO_INTERVIEW_MENTIONS_RULE, hasInterviewer, labelOf, type LabeledTranscript } from "@/lib/speakers";

export interface MentionOptions {
  /**
   * Flag "Theo" in title case. Only when the source never mentions a Theo, so
   * a real person named Theo (a son, a friend) is left alone.
   */
  flagTitleCaseTheo: boolean;
}

export interface FlaggedParagraph {
  /** Index into splitParagraphs(text): paragraphs sit at even indexes. */
  index: number;
  text: string;
  matches: string[];
}

/** Always flagged: these never belong in the author's book. */
const ALWAYS: RegExp[] = [
  /\bT\.\s?H\.\s?E\.\s?O\b\.?/gi, // T.H.E.O., any case, with or without the last dot
  /\bTHEO\b/g, // all caps (THEOLOGY has no word break after the O)
  /\b(?:the|my)\s+interviewer\b/gi,
  /\bD[.-]?\s?scribe\b/gi, // D.Scribe, D.scribe, Dscribe ("describe" never matches)
];
/** Title-case Theo, never Theology / Theory / Theodore. */
const TITLE_THEO = /\bTheo\b/g;

/**
 * Paragraphs and the separators between them: paragraphs at even indexes,
 * line-break separators at odd ones, so join("") is the original text. Every
 * line counts as its own unit (headings, single-newline prose), which keeps
 * what goes to the repair model small.
 */
export function splitParagraphs(text: string): string[] {
  return text.split(/(\n\s*)/);
}

/** A flagged unit longer than this is not sent for repair (logged as left over). */
const MAX_UNIT_CHARS = 4000;

function matchesIn(paragraph: string, opts: MentionOptions): string[] {
  const out: string[] = [];
  for (const re of opts.flagTitleCaseTheo ? [...ALWAYS, TITLE_THEO] : ALWAYS) {
    for (const m of paragraph.matchAll(re)) out.push(m[0]);
  }
  return out;
}

function flaggedIn(parts: string[], opts: MentionOptions): FlaggedParagraph[] {
  const out: FlaggedParagraph[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const matches = matchesIn(parts[i], opts);
    if (matches.length) out.push({ index: i, text: parts[i], matches });
  }
  return out;
}

/** Paragraphs of a chapter that mention the interviewer, an interview, D.Scribe or T.H.E.O. */
export function findInterviewMentions(text: string, opts: MentionOptions): FlaggedParagraph[] {
  return flaggedIn(splitParagraphs(text), opts);
}

/**
 * Ways an author talks TO T.H.E.O. in a brainstorm ("Thanks, Theo.", "Hey
 * Theo"). Those don't mean a real Theo is in the story, so they don't switch
 * off title-case flagging.
 */
// Greeting words only: a bare ", Theo" is also how an author names a real
// person ("my son, Theo, was born in March"), so it always counts.
const ADDRESS: RegExp[] = [
  /\b(?:hey|hi|hello|thanks|thank you|okay|ok|sorry|bye)\s*,?\s+Theo\b/gi,
];

function withoutAddress(s: string): string {
  return ADDRESS.reduce((acc, re) => acc.replace(re, " "), s);
}

/**
 * True when the material behind the chapter names a Theo outside T.H.E.O.'s
 * own questions: any line of an uploaded recording (author or someone else),
 * the author's brainstorm answers (minus lines addressed to T.H.E.O.), or the
 * author's Publisher-Ready interview answers.
 */
export function sourceMentionsTheo(transcripts: LabeledTranscript[], answers: string[] = []): boolean {
  const texts: string[] = [];
  for (const t of transcripts) {
    if (hasInterviewer(t)) {
      for (const s of t.segments ?? []) if (labelOf(t, s.speaker)?.role !== "interviewer") texts.push(withoutAddress(s.text ?? ""));
    } else {
      texts.push(t.full_text ?? "");
    }
  }
  texts.push(...answers.map(withoutAddress));
  return texts.some((s) => /\bTheo\b/.test(s));
}

export function mentionOptionsFor(transcripts: LabeledTranscript[], answers: string[] = []): MentionOptions {
  return { flagTitleCaseTheo: !sourceMentionsTheo(transcripts, answers) };
}

// ─── repair ──────────────────────────────────────────────────────────────────

export type FastAsk = (
  system: string,
  user: string,
  options: { model: "fast"; maxTokens: number; temperature: number },
) => Promise<{ text: string; usage: ClaudeUsage }>;

/** Haiku 4.5 list prices, $ per million tokens (MODELS.fast), for the cost log only. */
const FAST_USD_PER_MTOK = { in: 1, out: 5 };

export const REPAIR_SYSTEM = `You fix paragraphs from a chapter of someone's book. The book is written in the author's own first person. Each paragraph you get slipped in a mention of how the book was made: the interviewer who gathered the author's stories (T.H.E.O., also written THEO or Theo), an interview, a conversation with an interviewer, D.Scribe, or AI.

Rewrite each paragraph so it no longer mentions any of that, changing as little as possible:
- Keep the author's voice, tense and first person, and keep every sentence that doesn't need to change exactly as it is.
- Turn what the author said in answers into the author's own thoughts and memories.
- An observation the interviewer made may stay only where the author agreed with it in their own words; then write it as the author's own realisation. Otherwise leave it out. Never invent anything to fill the gap.
- If a mention is really about a person in the author's own life (a job interviewer, a reporter, someone actually named Theo), return that paragraph exactly as it is.
- If nothing is left once the mention is gone, return an empty string for that paragraph.
- No em dashes.

THE RULE:
${NO_INTERVIEW_MENTIONS_RULE}

Reply with JSON only: {"paragraphs":[{"id":"P1","text":"..."}]}, one entry per paragraph you were given, same ids.`;

export interface RepairResult {
  text: string;
  /** Paragraphs flagged before the first repair. */
  flagged: number;
  /** Paragraphs still flagged after the last attempt. */
  remaining: number;
  /** Model calls made (at most 2: the repair and one retry). */
  attempts: number;
  usage: ClaudeUsage;
}

/** Leading and trailing whitespace of a paragraph, kept around its replacement. */
function edges(p: string): [string, string] {
  return [p.match(/^\s*/)![0], p.match(/\s*$/)![0]];
}

/**
 * Rewrite only the flagged paragraphs of a chapter. Unflagged paragraphs and
 * the separators around them stay byte-for-byte identical; a paragraph the
 * model empties is removed along with one adjacent separator. Re-scans after
 * the repair and retries once. Throws if the model call fails (the caller,
 * guardInterviewMentions, keeps the original text).
 */
export async function repairInterviewMentions(
  text: string,
  opts: MentionOptions & { ask?: FastAsk },
): Promise<RepairResult> {
  const ask = opts.ask ?? (askClaudeWithUsage as FastAsk);
  const parts = splitParagraphs(text);
  const removed = new Set<number>();
  const usage: ClaudeUsage = { input_tokens: 0, output_tokens: 0 };
  const firstFlagged = flaggedIn(parts, opts).length;
  let attempts = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    const flagged = flaggedIn(parts, opts).filter((f) => !removed.has(f.index) && f.text.length <= MAX_UNIT_CHARS);
    if (!flagged.length) break;
    const payload = flagged.map((f, i) => ({ id: `P${i + 1}`, text: f.text.trim() }));
    const chars = payload.reduce((n, p) => n + p.text.length, 0);
    attempts++;
    const res = await ask(
      REPAIR_SYSTEM,
      `PARAGRAPHS TO FIX:\n${JSON.stringify({ paragraphs: payload })}`,
      { model: "fast", maxTokens: Math.min(8192, 1024 + Math.ceil(chars / 2)), temperature: 0.2 },
    );
    usage.input_tokens += res.usage.input_tokens;
    usage.output_tokens += res.usage.output_tokens;

    let reply: { paragraphs?: { id?: unknown; text?: unknown }[] };
    try {
      reply = JSON.parse(cleanJsonLite(res.text));
    } catch {
      continue; // unreadable reply: the retry gets a fresh call
    }
    const byId = new Map<string, string>();
    for (const p of reply.paragraphs ?? []) if (typeof p?.id === "string" && typeof p.text === "string") byId.set(p.id, p.text);

    flagged.forEach((f, i) => {
      const next = byId.get(`P${i + 1}`);
      if (next === undefined) return;
      const clean = sanitizeGenerated(next);
      if (!clean) {
        removed.add(f.index);
        return;
      }
      if (clean === f.text.trim()) return;
      const [lead, trail] = edges(f.text);
      parts[f.index] = lead + clean + trail;
    });
  }

  // Drop emptied paragraphs with one neighbouring separator.
  for (const i of [...removed].sort((a, b) => b - a)) {
    if (i + 1 < parts.length) parts.splice(i, 2);
    else if (i > 0) parts.splice(i - 1, 2);
    else parts.splice(i, 1);
  }
  const out = parts.join("");
  return { text: out, flagged: firstFlagged, remaining: findInterviewMentions(out, opts).length, attempts, usage };
}

export interface GuardLog {
  route: string;
  userId: string;
  projectId?: string;
  chapterId?: string;
  step?: string;
}

/**
 * The repair sits between a fully generated (and billed) chapter and its
 * save, so it gets a hard ceiling: past this the original text is saved.
 */
export const GUARD_TIMEOUT_MS = 30_000;

/**
 * Scan a finished chapter and repair any interview mentions. Returns the text
 * to save: unchanged when nothing is flagged, the repaired text otherwise
 * (even if a mention survives the retry, which logs a warning), and the
 * original text if the repair errors, times out or would leave the chapter
 * empty.
 */
export async function guardInterviewMentions(
  text: string,
  opts: MentionOptions & { log: GuardLog; ask?: FastAsk; timeoutMs?: number },
): Promise<string> {
  const flagged = findInterviewMentions(text, opts);
  if (!flagged.length) return text;
  const where = { route: opts.log.route, userId: opts.log.userId };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`interview-guard repair timed out after ${opts.timeoutMs ?? GUARD_TIMEOUT_MS} ms`)), opts.timeoutMs ?? GUARD_TIMEOUT_MS);
  });
  try {
    const r = await Promise.race([repairInterviewMentions(text, opts), deadline]);
    const usd = (r.usage.input_tokens * FAST_USD_PER_MTOK.in + r.usage.output_tokens * FAST_USD_PER_MTOK.out) / 1_000_000;
    const meta = {
      projectId: opts.log.projectId, chapterId: opts.log.chapterId, step: opts.log.step,
      flagged: r.flagged, remaining: r.remaining, attempts: r.attempts,
      matches: [...new Set(flagged.flatMap((f) => f.matches))].slice(0, 10),
      usage: r.usage, usd: Number(usd.toFixed(6)), billed: false,
    };
    if (!r.text.trim()) {
      logger.warn("interview-guard: repair emptied the chapter; keeping the original", { ...where, meta });
      return text;
    }
    if (r.remaining > 0) logger.warn("interview-guard: mentions left after one retry; saving the repaired text", { ...where, meta });
    else logger.info("interview-guard: repaired interview mentions", { ...where, meta });
    return r.text;
  } catch (err) {
    logger.error("interview-guard: repair failed; keeping the original text", { ...where, error: err, meta: { chapterId: opts.log.chapterId, step: opts.log.step } });
    return text;
  } finally {
    clearTimeout(timer);
  }
}
