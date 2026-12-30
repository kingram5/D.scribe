import { askClaudeWithUsage, cleanJson, type ClaudeUsage } from "@/lib/claude-lite";
import { SCRIPTURE_AUDIENCES } from "@/lib/audience-profiles";
import { hasPropagandaAttribution, isEnrichmentCandidate, pickedEnrichments, type EnrichmentSource, type PickedEnrichment } from "@/lib/enrichment-policy";
import { logger } from "@/lib/logger";
import { choosePrompt, ENRICH_SYSTEM, enrichPrompt } from "@/lib/prompts/enrich";
import { searchPages } from "@/lib/research-search";
import { parseVerseRef, versesOverlap, verseSource, type VerseRef } from "./bible";
import { citedLines, fetchWikiquote, findOnPage, personName, similarity, words, type WikiPage } from "./wikiquote";
import { findOnWeb, webLookupEnabled } from "./web";

export const MAX_NEW_QUOTES = 8;
const MAX_SAVED = 3;
/** Shorter saved snippets ("the decisive moment") mean nothing alone. */
const MIN_SAVED_WORDS = 7;
const MODEL_MS = 35_000;
const LOOKUP_MS = 10_000;
/** NLT and NIV verses cost one web search each. */
const MAX_VERSE_SEARCHES = 5;
const CHOOSE_MS = 15_000;
/** A second try is only worth starting while it can still finish in time. */
const RETRY_BEFORE_MS = 15_000;

export interface FoundQuote extends PickedEnrichment { source_url: string; saved: boolean }
export interface LookupInput {
  title: string; summary: string; keyPoints: string[]; audience: string; bookTitle?: string | null; translation?: string | null;
  saved: EnrichmentSource[];
  /** A book of prayers: scripture and nothing else, whatever the audience says. */
  versesOnly?: boolean;
  /** Everything this book has already been shown. */
  shown: { quote_text: string; source_title?: string | null }[];
}
/** `usage` and `searches` are our cost, for the log. The writer pays a flat price. */
export interface LookupResult { items: FoundQuote[]; usage: ClaudeUsage; searches: number; dropped: { what: string; why: string }[] }
export class UnreadableAnswerError extends Error {}

/** Verses belong in a faith book only. A translation is set only for faith audiences. */
export function wantsScripture(input: Pick<LookupInput, "audience" | "translation" | "bookTitle" | "title" | "summary">): boolean {
  if (SCRIPTURE_AUDIENCES.includes(input.audience) || input.translation) return true;
  const hits = `${input.bookTitle ?? ""} ${input.title} ${input.summary}`.toLowerCase()
    .match(/\b(?:god|jesus|christ|christian|scripture|bible|biblical|gospel|church|prayer|holy spirit|sermon|discipleship)\b/g);
  return new Set(hits).size >= 2;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : []);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function parseAnswer(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(cleanJson(text));
    return isObject(parsed) ? parsed : null;
  } catch { return null; }
}

const typeOf = (source: string): string =>
  /\b(?:speech|address|sermon|lecture|remarks|inaugural|commencement|talk at)\b/i.test(source) ? "speech"
    : /\b(?:interview|article|essay|magazine|journal|newspaper)\b/i.test(source) ? "article" : "book";

/**
 * The model only suggests. Saved sources are picked by number, verses by
 * reference, and famous quotes by person and remembered words; the wording
 * always comes from the saved source, the stored Bible, the search result or the
 * fetched page.
 */
export async function lookUpQuotes(input: LookupInput): Promise<LookupResult> {
  const started = Date.now();
  const faith = input.versesOnly || wantsScripture(input);
  const saved = (input.versesOnly ? [] : input.saved).filter((s) => words(s.text).length >= MIN_SAVED_WORDS).slice(0, 20);
  const prompt = enrichPrompt({ ...input, faith, saved });

  let answer = await askClaudeWithUsage(ENRICH_SYSTEM, prompt, { temperature: 0.4, maxTokens: 3000, timeoutMs: MODEL_MS });
  let picks = parseAnswer(answer.text);
  if (!picks && Date.now() - started < RETRY_BEFORE_MS) {
    answer = await askClaudeWithUsage(ENRICH_SYSTEM, `${prompt}\n\nYour previous response was not valid JSON. Return ONLY the JSON object, and escape every double quote inside a string value as \\".`, { temperature: 0.2, maxTokens: 3000, timeoutMs: MODEL_MS });
    picks = parseAnswer(answer.text);
  }
  if (!picks) throw new UnreadableAnswerError("Couldn't read the quote results. Please try again.");

  const dropped: LookupResult["dropped"] = [];
  const usage = { ...answer.usage };
  let searches = 0;
  const [verses, quotes] = await Promise.all([
    faith ? findVerses(list(picks.verses).slice(0, 8), input, dropped, (count) => { searches = count; }) : [],
    input.versesOnly ? [] : findFamous(list(picks.quotes).slice(0, 12), picks.voices, faith ? 4 : 6, input, dropped, usage),
  ]);
  const fromSaved: FoundQuote[] = pickedEnrichments(list(picks.saved), saved).slice(0, MAX_SAVED)
    .map((q) => ({ ...q, source_url: saved.find((s) => s.text === q.quote_text)?.source_url ?? "", saved: true }));

  // Take turns so one kind never crowds out the others.
  const items: FoundQuote[] = [];
  const queues = [verses, quotes, fromSaved];
  while (items.length < MAX_NEW_QUOTES && queues.some((q) => q.length)) {
    for (const queue of queues) {
      const next = queue.shift();
      if (!next || items.length >= MAX_NEW_QUOTES) continue;
      if (!isEnrichmentCandidate(next)) dropped.push({ what: next.quote_text, why: "fails the quote policy" });
      else if ([...input.shown, ...items].some((s) => sameQuote(s.quote_text, next.quote_text))) dropped.push({ what: next.quote_text, why: "already shown in this book" });
      else items.push(next);
    }
  }
  return { items, usage, searches, dropped };
}

/** Same words, or one is a piece of the other. */
export function sameQuote(a: string, b: string): boolean {
  const x = ` ${words(a).join(" ")} `, y = ` ${words(b).join(" ")} `;
  return x.includes(y) || y.includes(x) || similarity(a, b) >= 0.8;
}

async function findVerses(picks: Record<string, unknown>[], input: LookupInput, dropped: LookupResult["dropped"], onSearches: (count: number) => void): Promise<FoundQuote[]> {
  const source = verseSource(input.translation);
  const taken: VerseRef[] = input.shown.map((s) => parseVerseRef(s.source_title)).filter((r) => r !== null);
  const wanted: { ref: VerseRef; what: string; note: string }[] = [];
  for (const pick of picks) {
    const what = str(pick.reference);
    const ref = parseVerseRef(what);
    if (!ref) { dropped.push({ what, why: "not a verse reference" }); continue; }
    if (taken.some((t) => versesOverlap(t, ref))) { dropped.push({ what, why: "already shown in this book" }); continue; }
    if (!source.ready) { dropped.push({ what, why: `no web search available for the ${source.label}` }); continue; }
    // Best fit comes first, so the cap costs the weakest suggestions.
    if (source.searched && wanted.length >= MAX_VERSE_SEARCHES) { dropped.push({ what, why: "over the search limit" }); continue; }
    taken.push(ref);
    wanted.push({ ref, what, note: str(pick.relevance_note) });
  }
  const signal = AbortSignal.timeout(LOOKUP_MS);
  const found = await Promise.all(wanted.map(async ({ ref, what, note }): Promise<FoundQuote | null> => {
    const verse = await source.find(ref, signal);
    if (verse) return { ...verse, source_type: "scripture", relevance_note: note, saved: false };
    dropped.push({ what, why: source.searched ? `${source.label} wording not settled by the search` : `no such passage in the ${source.label}, too long, or starts mid-sentence` });
    return null;
  }));
  if (source.searched) onSearches(wanted.length);
  return found.filter((v) => v !== null);
}

// "|" separates names in the lookup address, so a name holding one is refused.
const usableName = (name: string): boolean => name.length >= 2 && name.length <= 80 && !/[|#<>[\]{}]/.test(name) && !hasPropagandaAttribution({ source_author: name });

/** `want` is how many famous quotes this chapter should end up with. */
async function findFamous(picks: Record<string, unknown>[], voices: unknown, want: number, input: LookupInput, dropped: LookupResult["dropped"], usage: ClaudeUsage): Promise<FoundQuote[]> {
  const asked = picks.map((p) => ({ text: str(p.quote), author: str(p.author), note: str(p.relevance_note) }))
    .filter((p) => p.text && usableName(p.author));
  const others = (Array.isArray(voices) ? voices : []).map(str).filter(usableName).slice(0, 8);
  const names = [...new Set([...asked.map((p) => p.author), ...others])];
  if (!names.length) return [];

  const signal = AbortSignal.timeout(LOOKUP_MS);
  const groups: string[][] = [];
  for (let i = 0; i < names.length; i += 5) groups.push(names.slice(i, i + 5));
  const pages = new Map<string, WikiPage>();
  const failed = new Set<string>();
  await Promise.all(groups.map(async (group) => {
    try {
      for (const [name, page] of await fetchWikiquote(group, signal)) pages.set(name, page);
    } catch { group.forEach((n) => failed.add(n)); } // slow or down: show what the others found
  }));

  let webLeft = webLookupEnabled() ? 4 : 0;
  const found = await Promise.all(asked.map(async (p): Promise<FoundQuote | null> => {
    const what = `"${p.text}" (${p.author})`;
    const drop = (why: string) => { dropped.push({ what, why }); return null; };
    const page = pages.get(p.author);
    if (!page) return drop(failed.has(p.author) ? "lookup too slow or unavailable" : "no Wikiquote page for this person");
    const verdict = findOnPage(p.text, page);
    if (verdict.ok) {
      return { quote_text: verdict.quote_text, source_author: personName(page), source_title: verdict.source, source_url: page.url, source_type: typeOf(verdict.source), relevance_note: p.note, saved: false };
    }
    // Known-bad quotes stop here. Only the unknown ones get a web search.
    if (verdict.reason !== "not on the page" || webLeft <= 0) return drop(verdict.reason);
    // The search may only ever see a published quote, never the writer's own words.
    if ([input.title, input.summary, ...input.keyPoints].some((t) => t && ` ${words(t).join(" ")} `.includes(` ${words(p.text).join(" ")} `))) return drop("matches the chapter's own text");
    webLeft--;
    const results = await Promise.race([
      searchPages(`"${p.text}" ${p.author}`),
      new Promise<[]>((done) => signal.addEventListener("abort", () => done([]), { once: true })),
    ]);
    const hit = findOnWeb(p.text, p.author, results);
    return hit ? { ...hit, source_author: personName(page), source_type: typeOf(hit.source_title), relevance_note: p.note, saved: false } : drop("not found on a page we trust");
  }));

  // Two suggestions can land on the same passage, and one voice should not fill the list.
  const out: FoundQuote[] = [];
  const add = (q: FoundQuote | null) => {
    if (!q || [...input.shown, ...out].some((o) => sameQuote(o.quote_text, q.quote_text))) return;
    if (out.filter((o) => o.source_author === q.source_author).length >= 2) dropped.push({ what: q.quote_text, why: "already two from this person" });
    else out.push(q);
  };
  found.forEach(add);
  if (out.length < want) (await chooseFromPages([...new Set(pages.values())], want - out.length, asked.map((p) => p.text), input, out, usage)).forEach(add);
  return out;
}

/**
 * Remembered quotes are often the misquoted ones, so many fail the check. Top up
 * from cited lines on the pages we already hold, picked by number with the
 * small model. If it fails or is slow, the writer still gets what was confirmed.
 */
async function chooseFromPages(pages: WikiPage[], count: number, remembered: string[], input: LookupInput, have: FoundQuote[], total: ClaudeUsage): Promise<FoundQuote[]> {
  const about = [input.title, input.summary, ...input.keyPoints, ...remembered].join(" ");
  const lines = citedLines(pages, about).filter((l) => ![...input.shown, ...have].some((s) => sameQuote(s.quote_text, l.text)));
  if (!lines.length) return [];
  try {
    const { text, usage } = await askClaudeWithUsage(ENRICH_SYSTEM, choosePrompt({ ...input, count, lines }), { model: "fast", temperature: 0.2, maxTokens: 800, timeoutMs: CHOOSE_MS });
    // One cost figure for the log, at the main model's rate. The small model costs
    // a third of that for input and output alike ($1/$5 against $3/$15).
    total.input_tokens += Math.ceil(usage.input_tokens / 3);
    total.output_tokens += Math.ceil(usage.output_tokens / 3);
    const picks = list(JSON.parse(cleanJson(text)));
    const used = new Set<number>();
    return picks.flatMap((pick): FoundQuote[] => {
      const n = Number(pick.line);
      const line = Number.isInteger(n) ? lines[n - 1] : undefined;
      if (!line || used.has(n)) return [];
      used.add(n);
      return [{ quote_text: line.text, source_author: line.author, source_title: line.source, source_url: line.url, source_type: typeOf(line.source), relevance_note: str(pick.relevance_note), saved: false }];
    }).slice(0, count);
  } catch (error) {
    logger.error("Choosing from cited lines failed", { route: "/api/enrich", error });
    return [];
  }
}
