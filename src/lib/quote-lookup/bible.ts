/**
 * Verse wording never comes from a model. `verseSource` is the one place that
 * decides where it does come from:
 *  - KJV and BSB: the public-domain texts stored in this repo (the Berean
 *    Standard Bible was dedicated to the public domain 2023-04-30).
 *  - NLT and NIV: a web search for that one verse (see verse-search.ts). We hold
 *    no copy of either.
 *  - Every other translation, or none chosen: the BSB, labelled BSB.
 * Rebuild the stored data with scripts/build-bible-data.mjs.
 */
import { isSearchedTranslation, SEARCHED_TRANSLATIONS, type SearchedTranslation } from "@/lib/quote-notes";
import { searchVerse, verseSearchReady } from "./verse-search";
import { trimOuterQuotes } from "./wikiquote";

const BOOKS: [id: string, name: string, slug: string, aliases: string][] = [
  ["GEN", "Genesis", "genesis", "gen"], ["EXO", "Exodus", "exodus", "ex exod"], ["LEV", "Leviticus", "leviticus", "lev"],
  ["NUM", "Numbers", "numbers", "num"], ["DEU", "Deuteronomy", "deuteronomy", "deut dt"], ["JOS", "Joshua", "joshua", "josh"],
  ["JDG", "Judges", "judges", "judg"], ["RUT", "Ruth", "ruth", ""], ["1SA", "1 Samuel", "1_samuel", "1sam"], ["2SA", "2 Samuel", "2_samuel", "2sam"],
  ["1KI", "1 Kings", "1_kings", "1kgs"], ["2KI", "2 Kings", "2_kings", "2kgs"], ["1CH", "1 Chronicles", "1_chronicles", "1chron 1chr"],
  ["2CH", "2 Chronicles", "2_chronicles", "2chron 2chr"], ["EZR", "Ezra", "ezra", ""], ["NEH", "Nehemiah", "nehemiah", "neh"],
  ["EST", "Esther", "esther", "esth"], ["JOB", "Job", "job", ""], ["PSA", "Psalm", "psalms", "psalms ps psa"], ["PRO", "Proverbs", "proverbs", "prov proverb"],
  ["ECC", "Ecclesiastes", "ecclesiastes", "eccl ecc"], ["SNG", "Song of Solomon", "songs", "songofsongs song"], ["ISA", "Isaiah", "isaiah", "isa"],
  ["JER", "Jeremiah", "jeremiah", "jer"], ["LAM", "Lamentations", "lamentations", "lam"], ["EZK", "Ezekiel", "ezekiel", "ezek"], ["DAN", "Daniel", "daniel", "dan"],
  ["HOS", "Hosea", "hosea", "hos"], ["JOL", "Joel", "joel", ""], ["AMO", "Amos", "amos", ""], ["OBA", "Obadiah", "obadiah", "obad"], ["JON", "Jonah", "jonah", ""],
  ["MIC", "Micah", "micah", "mic"], ["NAM", "Nahum", "nahum", "nah"], ["HAB", "Habakkuk", "habakkuk", "hab"], ["ZEP", "Zephaniah", "zephaniah", "zeph"],
  ["HAG", "Haggai", "haggai", "hag"], ["ZEC", "Zechariah", "zechariah", "zech"], ["MAL", "Malachi", "malachi", "mal"], ["MAT", "Matthew", "matthew", "matt mt"],
  ["MRK", "Mark", "mark", "mk"], ["LUK", "Luke", "luke", "lk"], ["JHN", "John", "john", "jn"], ["ACT", "Acts", "acts", ""], ["ROM", "Romans", "romans", "rom"],
  ["1CO", "1 Corinthians", "1_corinthians", "1cor"], ["2CO", "2 Corinthians", "2_corinthians", "2cor"], ["GAL", "Galatians", "galatians", "gal"],
  ["EPH", "Ephesians", "ephesians", "eph"], ["PHP", "Philippians", "philippians", "phil"], ["COL", "Colossians", "colossians", "col"],
  ["1TH", "1 Thessalonians", "1_thessalonians", "1thess"], ["2TH", "2 Thessalonians", "2_thessalonians", "2thess"], ["1TI", "1 Timothy", "1_timothy", "1tim"],
  ["2TI", "2 Timothy", "2_timothy", "2tim"], ["TIT", "Titus", "titus", ""], ["PHM", "Philemon", "philemon", "philem"], ["HEB", "Hebrews", "hebrews", "heb"],
  ["JAS", "James", "james", "jas"], ["1PE", "1 Peter", "1_peter", "1pet"], ["2PE", "2 Peter", "2_peter", "2pet"], ["1JN", "1 John", "1_john", "1jn"],
  ["2JN", "2 John", "2_john", "2jn"], ["3JN", "3 John", "3_john", "3jn"], ["JUD", "Jude", "jude", ""], ["REV", "Revelation", "revelation", "rev revelations"],
];

const key = (name: string) => name.toLowerCase().replace(/^(first|i)(?=\s)/, "1").replace(/^(second|ii)(?=\s)/, "2").replace(/^(third|iii)(?=\s)/, "3").replace(/[^a-z0-9]/g, "");
const BY_NAME = new Map(BOOKS.flatMap(([id, name, , aliases]) => [name, ...aliases.split(" ").filter(Boolean)].map((n) => [key(n), id] as const)));
const BY_ID = new Map(BOOKS.map((b) => [b[0], b]));

export interface VerseRef { book: string; chapter: number; from: number; to: number }

/** Longest passage offered as one quote. */
export const MAX_VERSES = 3;

/** "1 Cor. 13:4-7" -> parts. Null for anything that is not one passage in one chapter. */
export function parseVerseRef(input: unknown): VerseRef | null {
  if (typeof input !== "string") return null;
  const m = input.trim().match(/^((?:[1-3]|i{1,3}|first|second|third)?\s*[a-z][a-z. ]*?)\s*(\d{1,3}):(\d{1,3})(?:\s*[-\u2013\u2014]\s*(\d{1,3}))?(?:\s*\([^)]*\))?$/i);
  const book = m && BY_NAME.get(key(m[1]));
  if (!m || !book) return null;
  const from = Number(m[3]);
  const to = m[4] ? Number(m[4]) : from;
  return to >= from ? { book, chapter: Number(m[2]), from, to } : null;
}

export function versesOverlap(a: VerseRef, b: VerseRef): boolean {
  return a.book === b.book && a.chapter === b.chapter && a.from <= b.to && b.from <= a.to;
}

const TEXTS = {
  BSB: { dir: "bsb", name: "Berean Standard Bible" },
  KJV: { dir: "kjv", name: "King James Version" },
} as const;
export type StoredTranslation = keyof typeof TEXTS;

export interface Verse { quote_text: string; source_author: string; source_title: string; source_url: string }

/** "Isaiah 43:18-19" */
export function referenceOf(ref: VerseRef): string {
  return `${BY_ID.get(ref.book)![1]} ${ref.chapter}:${ref.to > ref.from ? `${ref.from}-${ref.to}` : ref.from}`;
}

export interface VerseSource {
  label: string;
  name: string;
  /** True when each verse costs a web search, so callers cap how many they ask for. */
  searched: boolean;
  /** False when this source cannot answer at all (no search key). */
  ready: boolean;
  /** Null when the passage does not exist or its wording cannot be settled. It is never filled in. */
  find(ref: VerseRef, signal: AbortSignal): Promise<Verse | null>;
}

/**
 * The one switch point. To serve the NLT from API.Bible once there is a key, add
 * a case here that returns the same shape; nothing else has to change.
 */
export function verseSource(chosen: string | null | undefined): VerseSource {
  if (isSearchedTranslation(chosen)) {
    return { label: chosen, name: SEARCHED_TRANSLATIONS[chosen].name, searched: true, ready: verseSearchReady(), find: (ref, signal) => searchedVerse(ref, chosen, signal) };
  }
  const code: StoredTranslation = chosen === "KJV" ? "KJV" : "BSB";
  return { label: code, name: TEXTS[code].name, searched: false, ready: true, find: (ref) => lookUpVerse(ref, code) };
}

async function searchedVerse(ref: VerseRef, code: SearchedTranslation, signal: AbortSignal): Promise<Verse | null> {
  // The stored BSB proves the passage exists and is what the words are compared with.
  const stored = await storedWords(ref, "BSB");
  if (!stored) return null;
  const reference = referenceOf(ref);
  const wording = await searchVerse(reference, ref, code, stored.join(" "), signal);
  if (!wording) return null;
  return {
    quote_text: wording,
    source_author: SEARCHED_TRANSLATIONS[code].name,
    source_title: `${reference} (${code})`,
    source_url: `https://www.biblegateway.com/passage/?search=${encodeURIComponent(reference)}&version=${code}`,
  };
}

/** True for any real passage, even one whose words can't stand alone. */
export const passageExists = async (ref: VerseRef): Promise<boolean> => !!(await storedWords(ref, "BSB"));

/** The passage verse by verse, or null when it is too long or not in this text. */
async function storedWords(ref: VerseRef, translation: StoredTranslation): Promise<string[] | null> {
  if (!BY_ID.has(ref.book) || ref.to - ref.from + 1 > MAX_VERSES) return null;
  // One bundled JSON chunk per Bible book, loaded only when a verse needs it.
  const chapters = (translation === "KJV"
    ? (await import(`../../data/bible/kjv/${ref.book}.json`)).default
    : (await import(`../../data/bible/bsb/${ref.book}.json`)).default) as (string | null)[][];
  const verses = chapters[ref.chapter - 1]?.slice(ref.from - 1, ref.to) ?? [];
  const words = verses.filter((v): v is string => !!v);
  return words.length === ref.to - ref.from + 1 ? words : null;
}

export async function lookUpVerse(ref: VerseRef, translation: StoredTranslation): Promise<Verse | null> {
  const verses = await storedWords(ref, translation);
  // Starts mid-sentence ("and a woman there had been..."), so it can't stand alone.
  if (!verses || /^[^A-Za-z]*[a-z]/.test(verses[0])) return null;
  const { dir, name } = TEXTS[translation];
  return {
    quote_text: trimOuterQuotes(verses.join(" ")),
    source_author: name,
    source_title: `${referenceOf(ref)} (${translation})`,
    source_url: `https://biblehub.com/${dir}/${BY_ID.get(ref.book)![2]}/${ref.chapter}.htm`,
  };
}
