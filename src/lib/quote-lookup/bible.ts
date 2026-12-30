/**
 * Verse wording comes from Bible texts stored in this repo, never from a model.
 *
 * Only public-domain texts are here: the Berean Standard Bible (dedicated to the
 * public domain 2023-04-30) and the King James Version. NIV, ESV, NLT, NKJV,
 * NASB, CSB and The Message need a paid or written licence before a paid site
 * may serve them, so a book set to one of those gets the BSB, labelled BSB.
 * Rebuild the data with scripts/build-bible-data.mjs.
 */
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

/** The stored text used for a book's chosen translation. */
export function storedTranslation(chosen: string | null | undefined): StoredTranslation {
  return chosen === "KJV" ? "KJV" : "BSB";
}

export interface Verse { quote_text: string; source_author: string; source_title: string; source_url: string }

/** Null when the passage does not exist in this text: it is never filled in. */
export async function lookUpVerse(ref: VerseRef, translation: StoredTranslation): Promise<Verse | null> {
  const book = BY_ID.get(ref.book);
  if (!book || ref.to - ref.from + 1 > MAX_VERSES) return null;
  // One bundled JSON chunk per Bible book, loaded only when a verse needs it.
  const chapters = (translation === "KJV"
    ? (await import(`../../data/bible/kjv/${ref.book}.json`)).default
    : (await import(`../../data/bible/bsb/${ref.book}.json`)).default) as (string | null)[][];
  const verses = chapters[ref.chapter - 1]?.slice(ref.from - 1, ref.to) ?? [];
  if (verses.length !== ref.to - ref.from + 1 || verses.some((v) => !v)) return null;
  // Starts mid-sentence ("and a woman there had been..."), so it can't stand alone.
  if (/^[^A-Za-z]*[a-z]/.test(verses[0] ?? "")) return null;
  const { dir, name } = TEXTS[translation];
  const range = ref.to > ref.from ? `${ref.from}-${ref.to}` : `${ref.from}`;
  return {
    quote_text: trimOuterQuotes(verses.join(" ")),
    source_author: name,
    source_title: `${book[1]} ${ref.chapter}:${range} (${translation})`,
    source_url: `https://biblehub.com/${dir}/${book[2]}/${ref.chapter}.htm`,
  };
}
