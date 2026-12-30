/**
 * Second look on the open web for a quote Wikiquote does not carry.
 *
 * OFF unless QUOTE_WEB_LOOKUP=true: it has only been tested against made-up
 * pages, because no search key was available when it was built. Try it on real
 * searches before switching it on.
 */
import type { FetchedPage } from "@/lib/research-search";
import { MAX_QUOTE_WORDS, MIN_QUOTE_WORDS, sentences, words } from "./wikiquote";

export const webLookupEnabled = (): boolean => process.env.QUOTE_WEB_LOOKUP === "true";

/**
 * An allow list, not a block list. A misquote spreads by being repeated, so
 * "several sites agree" proves nothing; only edited or primary sites count.
 */
const REPUTABLE = [
  "gutenberg.org", "wikisource.org", "archive.org", "loc.gov", "archives.gov", "britannica.com", "nobelprize.org", "poetryfoundation.org",
  "poets.org", "ccel.org", "plato.stanford.edu", "kinginstitute.stanford.edu", "founders.archives.gov", "presidency.ucsb.edu",
  "bartleby.com", "npr.org", "nytimes.com", "theguardian.com", "theatlantic.com", "newyorker.com", "bbc.co.uk", "bbc.com", "hbr.org", "ted.com",
];
const DOUBT = /misattribut|misquot|falsely|apocryph|never (?:said|wrote)|did(?: not|n.t) (?:say|write)|no evidence|often attributed|commonly attributed|attributed to|disputed|paraphras/i;
const NEAR = 400;

export function isReputable(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return /\.(?:edu|gov)$/.test(host) || REPUTABLE.some((d) => host === d || host.endsWith(`.${d}`));
  } catch { return false; }
}

/** Every page is checked for doubt; one page that questions the quote sinks it. */
export function findOnWeb(proposed: string, author: string, pages: FetchedPage[]): { quote_text: string; source_title: string; source_url: string } | null {
  const wanted = words(proposed).join(" ");
  const surname = words(author).pop();
  if (!surname || wanted.split(" ").length < MIN_QUOTE_WORDS) return null;
  let found: { quote_text: string; source_title: string; source_url: string } | null = null;
  for (const page of pages) {
    const text = page.content.replace(/\s+/g, " ");
    const parts = sentences(text);
    for (let i = 0; i < parts.length; i++) {
      for (let j = i; j < Math.min(parts.length, i + 5); j++) {
        const run = parts.slice(i, j + 1).join(" ");
        const n = words(run).length;
        if (n > MAX_QUOTE_WORDS) break;
        if (!` ${words(run).join(" ")} `.includes(` ${wanted} `)) continue;
        const at = text.indexOf(run);
        const around = text.slice(Math.max(0, at - NEAR), at + run.length + NEAR);
        if (DOUBT.test(around)) return null;
        // The credit has to sit near the words, and the sentence must be the
        // quote itself, not a sentence that merely contains it.
        if (!found && isReputable(page.url) && words(around).includes(surname) && n <= wanted.split(" ").length + 2) {
          found = { quote_text: run.replace(/^["\u201c]|["\u201d]$/g, ""), source_title: page.title, source_url: page.url };
        }
        break;
      }
    }
  }
  return found;
}
