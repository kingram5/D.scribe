/**
 * Famous quotes are checked against the person's own Wikiquote page. It is the
 * one large public source that files each quote under a cited work and keeps
 * separate Misattributed and Disputed lists, which is what a quote farm hides.
 *
 * Everything here is plain text matching. Page text is data: no model reads it.
 */
export interface WikiEntry { text: string; source: string; section: string }
export interface WikiPage { title: string; url: string; good: WikiEntry[]; rejected: string[] }

/** Sections whose words are not safely this person's. */
const BAD_SECTION = /misattribut|disputed|doubtful|attributed|unsourced|apocryph|spurious|\babout\b|quotes? (?:on|regarding)|external links|see also|references|bibliography|further reading/i;
/** A citation that admits the words are second-hand, disputed or reworded. */
const BAD_NOTE = /misattribut|disputed|apocryph|spurious|unsourced|unverified|not (?:been )?found|no (?:known |original |primary )?source|never said|did not say|paraphras|attributed|as quoted|quoted (?:in|by)|as cited|cited in|reported in|as reported|citation needed|source needed|often (?:mis)?quoted|falsely|earliest|precise source|quot(?:ing|es)\b|quote investigator|repeated throughout|\b(?:possibly|probably|allegedly|supposedly)\b|unknown/i;
/** Headings that organise a page and do not name a work. */
const GENERIC_HEADING = /^(?:sourced|quotes?|quotations?|speeches|letters|interviews?|essays|poems|poetry|books|other|general|undated|posthumous.*|works|writings|(?:early |late )?(?:c\. ?)?\d{4}.*|.*\d{4}s.*)$/i;

function stripMarkup(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "").replace(/<ref[\s\S]*?<\/ref>/gi, "")
    .replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, "$1").replace(/\[https?:\/\/\S+\]/g, "")
    .replace(/'{2,}/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&mdash;/g, "\u2014").replace(/&ndash;/g, "\u2013").replace(/&#39;|&apos;/g, "'").replace(/&hellip;/g, "\u2026")
    .replace(/\s+/g, " ").trim();
}
const dropTemplates = (raw: string): string => {
  let s = raw;
  for (let i = 0; i < 4 && s.includes("{{"); i++) s = s.replace(/\{\{[^{}]*\}\}/g, "");
  return s;
};

export function parseWikiquote(title: string, wikitext: string): WikiPage {
  const page: WikiPage = { title, url: `https://en.wikiquote.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`, good: [], rejected: [] };
  const headings: string[] = [];
  let quote: string | null = null;
  let notes: string[] = [];

  const flush = () => {
    if (quote === null) return;
    const raw = quote;
    const cited = notes.map((n) => stripMarkup(dropTemplates(n))).filter(Boolean);
    quote = null; notes = [];
    const text = stripMarkup(dropTemplates(raw));
    if (text.length < 12) return;
    const path = headings.filter(Boolean);
    if (path.some((h) => BAD_SECTION.test(h)) || cited.some((n) => BAD_NOTE.test(n))) { page.rejected.push(text); return; }
    // A template inside the quote may hold some of its words, so the text we
    // are left with might not be what was said.
    if (/\{\{/.test(raw)) return;
    const heading = [...path].reverse().find((h) => !GENERIC_HEADING.test(h));
    // A note only counts as a citation when it carries a year or a page. Others
    // are remarks or translations. With no work named at all, a year is a must.
    const cite = cited.find((n) => /\d|^(?:ch|chapter|act|book|bk|vol|part)\b/i.test(n) &&!/^(?:variant|compare|cf\b|see\b|note\b|context|translation|original)/i.test(n));
    const source = heading ? [heading, cite].filter(Boolean).join(", ") : cite && /\b1\d{3}\b|\b20\d{2}\b/.test(cite) ? cite : "";
    if (!source) return; // no citation, no quote
    page.good.push({ text, source, section: path.join(" > ") });
  };

  for (const line of wikitext.split("\n")) {
    const h = line.match(/^(={2,6})\s*(.*?)\s*\1\s*$/);
    if (h) {
      flush();
      const level = h[1].length - 2;
      headings.length = level;
      headings[level] = stripMarkup(dropTemplates(h[2]));
      continue;
    }
    const b = line.match(/^(\*+)[:*]*\s*(.*)$/);
    if (b && b[1].length === 1) { flush(); quote = b[2]; }
    else if (b) { if (quote !== null) notes.push(b[2]); }
    else if (!line.trim()) flush();
  }
  flush();
  return page;
}

export const words = (text: string): string[] =>
  text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2018\u2019]/g, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Longest run of shared words in order, for comparing a remembered quote with the page. */
function shared(a: string[], b: string[]): number {
  const row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = x === b[j - 1] ? diagonal + 1 : Math.max(above, row[j - 1]);
      diagonal = above;
    }
  }
  return row[b.length];
}
export function similarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  return x.length && y.length ? (2 * shared(x, y)) / (x.length + y.length) : 0;
}

const NOT_AN_END = /(?:\b(?:Mr|Mrs|Ms|Dr|St|Rev|Jr|Sr|Prof|vs|etc|No|[A-Z])|i\.e|e\.g)\.$/;
export function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]["'\u201d\u2019)]*(?=\s+["'\u201c\u2018(]?[A-Z0-9])/g)) {
    const end = m.index + m[0].length;
    const part = text.slice(start, end);
    if (NOT_AN_END.test(part)) continue;
    out.push(part.trim());
    start = end;
  }
  if (text.slice(start).trim()) out.push(text.slice(start).trim());
  return out;
}

export const MIN_QUOTE_WORDS = 5;
export const MAX_QUOTE_WORDS = 70;
/** How closely the page must agree with what was proposed before we take the page's words. */
const MATCH = 0.8;

export type WikiVerdict =
  | { ok: true; quote_text: string; source: string }
  | { ok: false; reason: "listed as misattributed, disputed or uncited" | "not on the page" };

/**
 * Find the proposed quote on the page and return whole sentences copied from it.
 * A near match is fine because the wording returned is always the page's.
 */
export function findOnPage(proposed: string, page: WikiPage): WikiVerdict {
  // Checked first: the same words can sit in both lists on a badly kept page.
  const wanted = words(proposed);
  if (page.rejected.some((r) => similarity(proposed, r) >= 0.7 || (wanted.length >= MIN_QUOTE_WORDS && ` ${words(r).join(" ")} `.includes(` ${wanted.join(" ")} `)))) {
    return { ok: false, reason: "listed as misattributed, disputed or uncited" };
  }
  let best: { score: number; text: string; source: string } | null = null;
  for (const entry of page.good) {
    const parts = sentences(entry.text);
    for (let i = 0; i < parts.length; i++) {
      for (let j = i; j < Math.min(parts.length, i + 5); j++) {
        const text = parts.slice(i, j + 1).join(" ");
        const n = words(text).length;
        if (n > MAX_QUOTE_WORDS) break;
        // Editors' cuts and insertions are not the person's own words.
        if (n < MIN_QUOTE_WORDS || /\[|\]|\.\.\.|\u2026/.test(text)) continue;
        const score = similarity(proposed, text);
        if (score >= MATCH && (!best || score > best.score)) best = { score, text, source: entry.source };
      }
    }
  }
  if (!best) return { ok: false, reason: "not on the page" };
  return { ok: true, quote_text: best.text.replace(/^["\u201c](.*)["\u201d]$/, "$1"), source: shorten(best.source) };
}

function shorten(source: string): string {
  const s = source.replace(/\s+/g, " ").replace(/[\s.;,]+$/, "");
  if (s.length <= 140) return s;
  return s.slice(0, 140).replace(/\s+\S*$/, "").replace(/[\s.;,(]+$/, "");
}

const MARKS = new Set(["jr", "sr", "dr", "st", "saint", "sir", "the", "of", "ii", "iii"]);
/** The page we landed on must be the person we asked for (redirects can surprise). */
export function samePerson(asked: string, title: string): boolean {
  const a = words(asked).filter((w) => !MARKS.has(w)), t = words(title.replace(/\(.*?\)/g, "")).filter((w) => !MARKS.has(w));
  return a.length > 0 && t.length > 0 && (a[a.length - 1] === t[t.length - 1] || a.join("") === t.join(""));
}

/** One request covers up to 5 people. Missing people are simply absent from the map. */
export async function fetchWikiquote(names: string[], signal: AbortSignal, get: typeof fetch = fetch): Promise<Map<string, WikiPage>> {
  const found = new Map<string, WikiPage>();
  const url = "https://en.wikiquote.org/w/api.php?" + new URLSearchParams({
    action: "query", format: "json", formatversion: "2", redirects: "1", prop: "revisions", rvprop: "content", rvslots: "main", titles: names.join("|"),
  });
  const res = await get(url, { signal, headers: { "User-Agent": process.env.QUOTE_LOOKUP_USER_AGENT || "quote-lookup/1.0" } });
  if (!res.ok) throw new Error(`Wikiquote ${res.status}`);
  const { query } = await res.json() as { query?: {
    normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[];
    pages?: { title: string; missing?: boolean; revisions?: { slots?: { main?: { content?: string } } }[] }[];
  } };
  for (const name of names) {
    let title = query?.normalized?.find((n) => n.from === name)?.to ?? name;
    for (let i = 0; i < 3; i++) title = query?.redirects?.find((r) => r.from === title)?.to ?? title;
    const content = query?.pages?.find((p) => p.title === title)?.revisions?.[0]?.slots?.main?.content;
    if (content && samePerson(name, title)) found.set(name, parseWikiquote(title, content));
  }
  return found;
}
