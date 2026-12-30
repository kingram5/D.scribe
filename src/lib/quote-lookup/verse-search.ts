/**
 * NLT and NIV wording, read off the text the site's web search returns.
 *
 * We hold no copy of either Bible and no model supplies the words. One basic
 * search per verse; the result has to name the reference and the translation,
 * and the words must come from a Bible site's own page for that verse in that
 * translation, or match on two different sites. Anything unclear is dropped.
 *
 * First real searches 2026-12-29: 9 verses, all worded right, one cut off at a
 * paragraph break. reachesEnd and the stopping points in gather come from that.
 * A later run put NRSV words under an NLT label found on a single page, so one
 * ordinary page is never enough.
 */
import { logger } from "@/lib/logger";
import { searchPages, searchProvider, isResearchEnabled, type FetchedPage } from "@/lib/research-search";
import type { SearchedTranslation } from "@/lib/quote-notes";
import { parseVerseRef, type VerseRef } from "./bible";
import { closeSpeech, trimOuterQuotes, words } from "./wikiquote";

/**
 * Brave returns links only, so the shared client would open the Bible site's
 * page itself. We never do that: verses use a provider that returns the text.
 */
export const verseSearchReady = (): boolean => isResearchEnabled() && searchProvider() === "tavily";

const NAMES: [code: string, name: RegExp][] = [
  ["NLT", /\bNLT\b|New Living Translation/], ["NIV", /\bNIV\b|New International Version/], ["NIRV", /\bNIRV\b|\bNIrV\b|New International Reader/],
  ["ESV", /\bESV\w*|English Standard/], ["NKJV", /\bNKJV\b|New King James/], ["KJV", /\bKJV\b|(?<!New )King James/], ["NASB", /\bNASB\w*|New American Standard/],
  ["CSB", /\bH?CSB\b|Christian Standard/], ["BSB", /\bBSB\b|Berean/], ["AMP", /\bAMP\b|Amplified/], ["MSG", /\bMSG\b|The Message/], ["NET", /\bNET Bible\b/],
  ["RSV", /\bN?RSV\w*|Revised Standard/], ["ASV", /\bASV\b|(?<!New )American Standard/], ["CEV", /\bCEV\b|Contemporary English/], ["GNT", /\bGNT\b|Good News/],
  ["NCV", /\bNCV\b|New Century/], ["WEB", /World English/], ["YLT", /\bYLT\b|Young's Literal/],
];
const translationsIn = (text: string): string[] => NAMES.filter(([, re]) => re.test(text)).map(([code]) => code);
const onlyNames = (text: string, code: string): boolean => { const found = translationsIn(text); return found.length === 1 && found[0] === code; };

const REF = /(?:[1-3] ?)?[A-Z][a-z]+(?: of [A-Z][a-z]+)?\.? \d{1,3}:\d{1,3}(?: ?[-\u2013] ?\d{1,3})?/g;
const same = (a: VerseRef | null, b: VerseRef): boolean => !!a && a.book === b.book && a.chapter === b.chapter && a.from === b.from && a.to === b.to;
const refsIn = (text: string): string[] => text.match(REF) ?? [];
const names = (text: string, ref: VerseRef): boolean => refsIn(text).some((r) => same(parseVerseRef(r), ref));

/** Page furniture that ends a verse. */
const STOP = /^(?:read (?:full|more|the (?:full|whole))|footnotes?\b|cross[- ]references?\b|(?:next|previous) (?:chapter|verse)|(?:next|previous|share|copy|compare|study|listen|save)$|(?:share|copy|compare|save) (?:this|verse|link|all)|copyright|\u00a9|holy bible|scripture quot|in context|full chapter|listen to (?:this|the audio)|study (?:tools|bible|this)|bible gateway|download)/i;
const MAX_WORDS = 90;

/** Link targets, bold marks and footnote marks go. The words are left alone. */
function plainLines(content: string): string[] {
  return content
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\\([[\]()*_#])/g, "$1")
    .replace(/\[\s*\[[a-z]{1,2}\](?:\([^)]*\))?\s*\](?:\([^)]*\))?|\[[a-z]{1,2}\](?:\([^)]*\))?/g, "") // [a], [[a](#fn)]
    .replace(/\(\s*\[([A-Z]{1,2})\]\([^)]*\)\s*\)|\(\s*[A-Z]{1,2}\s*\)/g, "") // (A)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[\u00b9\u00b2\u00b3\u2070\u2074-\u2079]+/g, (n) => ` ${n.normalize("NFKC")} `)
    .replace(/[*_`]+|^[ \t]*#+[ \t]*/gm, "")
    .split(/\n|\s\|\s/)
    .map((line) => line.replace(/\s+/g, " ").trim());
}

const OTHER_VERSION = /([.!?]["'\u201d\u2019]*)\s+\(?(?!(?:LORD|GOD|THE|THIS|KING|AM|HOLY)\b)[A-Z][A-Z0-9]{1,6}\)?[:\s]+["'\u201c\u2018]*[A-Z].*$/;
/** Verse numbers inside the passage go; one from outside it means we read too far. */
function strip(text: string, ref: VerseRef): string | null {
  let out = text.trim();
  // Bible sites print the chapter number, not a 1, on a chapter's first verse.
  if (ref.from === 1) out = out.replace(new RegExp(`^${ref.chapter}[\\s.]*(?=\\D)`), "");
  for (let n = ref.from; n <= ref.to; n++) {
    out = n === ref.from ? out.replace(new RegExp(`^${n}[\\s.]*(?=\\D)`), "") : out.replace(new RegExp(`(^|[\\s.,;:!?"\u201d\u2019])${n}\\s*(?=[A-Za-z"'\u201c\u2018])`), "$1");
  }
  out = out.replace(new RegExp(`\\s${ref.to + 1}\\s*(?=[A-Za-z"'\u201c\u2018]).*$`), "").replace(/\s+/g, " ").replace(/ +([,.;:!?])/g, "$1")
    .replace(/([.;,!?])(?=[A-Z\u201c\u2018])/g, "$1 ").replace(/^["\u201c]\s+(?=["'\u201c\u2018])/, "").trim();
  // An outer speech mark that never closes here belongs to a longer passage.
  if (/^['\u2018][A-Z]/.test(out) && !/['\u2019]["\u201d]?$/.test(out)) out = out.slice(1);
  // "...all night. NMB And it came to pass": another translation starts there, whatever its letters.
  out = out.replace(OTHER_VERSION, "$1");
  if (!out.includes("(")) out = out.replace(/\)/g, ""); // half of a footnote mark
  if ((out.match(/"/g) ?? []).length % 2) out = out.replace(/^"|"$/, "");
  const count = words(out).length;
  if (count < 3 || count > MAX_WORDS || /\d|\.\.\.|\u2026|[[\]{}<>]|https?:/.test(out) || /^[^A-Za-z]*[a-z]/.test(out) || /[,:\u2014-]["'\u201d\u2019]*$/.test(out)) return null;
  return closeSpeech(trimOuterQuotes(out));
}

/** Every reading of the verse on one page that is clearly labelled with our translation. */
function readings(page: FetchedPage, ref: VerseRef, code: string): string[] {
  const lines = plainLines(page.content);
  const pageHasRef = names(page.title, ref);
  const pageIsOurs = pageHasRef && onlyNames(page.title, code);
  const found: string[] = [];
  const add = (text: string) => { const clean = strip(text, ref); if (clean) found.push(clean); };
  const label = NAMES.find(([c]) => c === code)![1];

  const opens = new RegExp(`^(?:${ref.from === 1 ? `1|${ref.chapter}` : ref.from})(?!\\d)`);
  /** Past section headings ("### A Better Way") to the line that carries the verse's own number, if there is one close by. */
  const past = (i: number): number => {
    for (let j = i, seen = 0; j < lines.length && seen < 4; j++) {
      if (!lines[j]) continue;
      if (opens.test(lines[j])) return j;
      if (/[.!?]["'\u201d\u2019)]*$/.test(lines[j]) || translationsIn(lines[j]).length) return i;
      seen++;
    }
    return i;
  };

  /**
   * The verse from line `i` on. A gap after a finished sentence may be the end, or
   * only a new paragraph, so each stopping point is offered and the fullest fit wins.
   */
  const gather = (first: string, i: number): string[] => {
    let text = first;
    const stops: string[] = [];
    for (; i < lines.length && words(text).length <= MAX_WORDS; i++) {
      const line = lines[i];
      if (!line) { if (/[.!?]["'\u201d\u2019)]*$/.test(text)) stops.push(text); continue; }
      // The same words again after a gap is the next translation, not more of the verse.
      if (stops.at(-1) === text && overlap(line, text) >= 0.35) break;
      if (STOP.test(line) || translationsIn(line).length || refsIn(line).length) break;
      const number = line.match(/^(\d{1,3})(?!\d)/);
      if (number && !(text === "" && opens.test(line)) && (Number(number[1]) < ref.from || Number(number[1]) > ref.to)) break;
      text = `${text} ${line}`.trim();
    }
    return [...new Set([...stops, text])];
  };

  lines.forEach((line, i) => {
    if (!line) return;
    // “Words” (Isaiah 43:19, NLT)
    for (const m of line.matchAll(/["\u201c]([^"\u201c\u201d]{12,600})["\u201d][\s(\u2013\u2014-]*([^"\u201c\u201d]{5,60})/g)) {
      if (names(m[2], ref) && onlyNames(m[2], code)) add(m[1]);
    }
    // A heading in our translation: "Isaiah 43:19 NLT", or "New Living Translation" on a page about this verse.
    const at = line.search(label);
    if (at >= 0 && at <= 40 && !/copyright|\u00a9/i.test(line)) {
      const named = line.slice(at).match(label)![0];
      let end = at + named.length;
      end += line.slice(end).match(/^\s*\((?:NLT|NIV)\)/)?.[0].length ?? 0;
      const after = line.slice(end).match(new RegExp(`^[\\s,(]*(${REF.source})`));
      if (after && names(after[1], ref)) end += after[0].length;
      const head = line.slice(0, end);
      const rest = line.slice(end).replace(/^[\s):,.\u2013\u2014-]+/, "");
      const refOk = names(head, ref) || (!refsIn(head).length && pageHasRef);
      // Headings in a row are the top of a table, and the words below may sit in any column.
      const beside = [lines.slice(0, i).findLast(Boolean), rest || lines.slice(i + 1).find(Boolean)].some((l) => !!l && words(l).length <= 14 && translationsIn(l).some((c) => c !== code));
      if (refOk && !beside && onlyNames(head, code) && words(head).length <= 14 && !translationsIn(rest).length) gather(rest, rest ? i + 1 : past(i + 1)).forEach(add);
    }
    // A page for this one verse in our translation, where the verse opens with its number.
    if (pageIsOurs && opens.test(line)) gather(line, i + 1).forEach(add);
  });
  return found;
}

const COMMON = new Set("a an and are as at be but by do for from has have he her him his i if in is it its me my not of on or our she so that the their them then there they this to up us was we were what when which who will with you your lord god shall unto".split(" "));
const stems = (text: string): Set<string> => new Set(words(text).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 4)));

/** Share of the first text's main words that the second also has. */
export function overlap(a: string, b: string): number {
  const x = stems(a), y = stems(b);
  return x.size && y.size ? [...x].filter((w) => y.has(w)).length / x.size : 0;
}
/** Set from data: see the KJV-against-BSB check in the tests. */
export const LOOSE_MATCH = 0.3;

/**
 * Does the reading get to the end of the verse? Its last words must share one with
 * the last words of the stored text. KJV against BSB, whole Bible: 2% wrongly dropped.
 */
export function reachesEnd(text: string, stored: string): boolean {
  const tail = (t: string, n: number) => words(t).filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 4)).slice(-n);
  const end = tail(stored, 5), got = new Set(tail(text, 10));
  return !end.length || end.some((w) => got.has(w));
}

const joined = (text: string): string => ` ${words(text).join(" ")} `;

/**
 * Where a verse is looked for: the site the quote links to, so the words are the
 * edition the author will see there. Others still carry older NLT printings, and
 * the open web answers a famous reference with commentaries.
 */
const SEARCH_SITES = ["biblegateway.com"];
/** Sites whose page title for a verse can be trusted to name the translation shown. */
const BIBLE_SITES = new Set(["biblegateway.com", "bible.com", "biblehub.com", "biblestudytools.com", "blueletterbible.org", "biblia.com", "dailyverses.net", "tyndale.com", "biblica.com"]);
const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^(?:www|m|mobile|classic|my)\./, ""); } catch { return ""; } };

/**
 * What a BibleGateway title says: "Romans 12:2 NLT;NIV - Don't copy the behavior".
 * The versions come in page order, and the words after the dash (sometimes behind a
 * section heading) are how the verse opens in the first of them.
 */
function titleOf(title: string): { codes: string[]; openings: string[][] } {
  const codes = title.match(/\d((?:[ ;,]+[A-Z][A-Z0-9-]{1,11})+)\s*(?:-|$)/)?.[1].split(/[ ;,]+/).filter(Boolean) ?? [];
  // The last word may be cut short.
  const openings = title.split(/\s-\s/).slice(1).map((part) => words(part).slice(0, -1)).filter((w) => w.length >= 3);
  return { codes, openings };
}

/**
 * Can this page be taken at its word that the reading is in our translation?
 * "opens": the title itself quotes these words as ours, so nothing else is needed.
 * NASB words once came back as NLT from a page titled "NASB1995;NLT" (12/30).
 */
function trusted(page: FetchedPage, ref: VerseRef, code: SearchedTranslation, reading: string): "opens" | "named" | null {
  if (!BIBLE_SITES.has(hostOf(page.url)) || !names(page.title, ref)) return null;
  const { codes, openings } = titleOf(page.title);
  if (hostOf(page.url) !== "biblegateway.com") return onlyNames(page.title, code) ? "named" : null;
  const said = words(reading);
  if (codes[0] === code && openings.some((o) => o.every((w, n) => said[n] === w))) return "opens";
  if (codes.length) return codes.length === 1 && codes[0] === code ? "named" : null;
  // No version in the title: the page of every version, each under its own label.
  return translationsIn(page.title).length ? null : "named";
}

/** The settled wording, or null. `stored` is the same passage in the BSB. */
export function settleWording(pages: FetchedPage[], ref: VerseRef, code: SearchedTranslation, stored: string): string | null {
  const size = words(stored).length;
  // Nothing extra, and nothing missing.
  const fit = (r: string) => overlap(r, stored) + overlap(stored, r);
  const found = pages.flatMap((page) => {
    const whole = [...new Set(readings(page, ref, code))]
      .filter((r) => words(r).length <= size * 2 + 8 && words(r).length >= size * 0.5 && reachesEnd(r, stored));
    const opens = whole.filter((r) => trusted(page, ref, code, r) === "opens");
    // The NLT can sit far from the stored text, so that test is only for words the title doesn't vouch for.
    const plausible = (opens.length ? opens : whole.filter((r) => overlap(r, stored) >= LOOSE_MATCH)).sort((a, b) => fit(b) - fit(a) || b.length - a.length);
    // Where other translations share the page, readings that differ settle nothing.
    const differ = plausible.some((a) => plausible.some((b) => !joined(a).includes(joined(b)) && !joined(b).includes(joined(a))));
    const best = !opens.length && !onlyNames(page.title, code) && differ ? undefined : plausible[0];
    return best ? [{ text: best, host: hostOf(page.url), own: !!trusted(page, ref, code, best) }] : [];
  });
  const agree = (a: string, b: string) => joined(a) === joined(b);

  // Bible sites' own pages for this verse in this translation. If two differ, one was misread.
  const own = found.filter((f) => f.own);
  if (own.length) return own.every((f) => agree(f.text, own[0].text)) ? own[0].text : null;
  // Otherwise two different sites must have the same words, and no other pair a different set.
  const pairs = found.filter((f) => found.some((g) => g.host !== f.host && agree(f.text, g.text)));
  return pairs.length && pairs.every((f) => agree(f.text, pairs[0].text)) ? pairs[0].text : null;
}

/** One basic search for one verse. The query holds the reference and nothing of the writer's. */
export async function searchVerse(reference: string, ref: VerseRef, code: SearchedTranslation, stored: string, signal: AbortSignal): Promise<string | null> {
  if (signal.aborted) return null;
  const pages = await Promise.race([
    searchPages(`${reference} ${code}`, SEARCH_SITES),
    new Promise<FetchedPage[]>((done) => signal.addEventListener("abort", () => done([]), { once: true })),
  ]);
  const wording = settleWording(pages, ref, code, stored);
  logger.info("Verse search", { route: "/lib/verse-search", meta: { reference, code, settled: !!wording, read: pages.map((p) => `${hostOf(p.url)}:${readings(p, ref, code).length}`), titles: pages.map((p) => p.title.slice(0, 60)) } });
  return wording;
}
