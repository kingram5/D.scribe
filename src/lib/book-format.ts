/** What kind of book this is (projects.book_format, migration 039). */
export const BOOK_FORMATS = ["chapters", "devotional", "collection", "story", "workbook"] as const;
export type BookFormat = (typeof BOOK_FORMATS)[number];

/** Story and Workbook are in the database already but not offered yet. */
export const FORMAT_CHOICES: { value: BookFormat; label: string; hint: string }[] = [
  { value: "chapters", label: "Chapters", hint: "One idea building from chapter to chapter." },
  { value: "devotional", label: "Devotional", hint: "Many short entries, each one complete on its own, grouped by theme." },
  { value: "collection", label: "Collection", hint: "Prayers gathered into one book, grouped by theme." },
];

export const isOfferedFormat = (v: unknown): v is BookFormat => FORMAT_CHOICES.some((f) => f.value === v);

/** A book of short entries. Anything unknown or missing is an ordinary chapters book. */
export const isEntryBook = (p: { book_format?: string | null } | null | undefined): boolean =>
  p?.book_format === "devotional" || p?.book_format === "collection";

/** What one entry is called on screen. One place to change it. */
export const ENTRY = { one: "prayer", many: "prayers", One: "Prayer", Many: "Prayers" };
export const entries = (n: number) => `${n} ${n === 1 ? ENTRY.one : ENTRY.many}`;

/** How many the book holds: the author's own number, or what is there once that is more.
 *  Only ever worked out to show it; their number itself is never written over. */
export const bookCount = (set: number, have: number) => Math.max(set, have);

/** Where a new book of entries starts, and how far the Structure step goes. */
export const ENTRY_DEFAULTS = { count: 50, words: 150 };
export const ENTRY_LIMITS = { minCount: 1, maxCount: 200, minWords: 50, maxWords: 1000, wordStep: 25 };

/**
 * Off until Kyle rules the Ink prices (cutting, ideas) and the free-account rule.
 * The server switch gates every model call and the creation of these books; the
 * public one shows the choice on the new-book page. Set both.
 */
export const entryBooksOn = () => process.env.ENTRY_BOOKS === "true";
export const ENTRY_BOOKS_OFFERED = process.env.NEXT_PUBLIC_ENTRY_BOOKS === "true";

/** The writing steps built for chapters would rewrite the author's own words, or wipe the book. */
export const ENTRY_NOT_YET = `This step isn't ready for a book of ${ENTRY.many} yet. Nothing was changed and no Ink was used.`;
