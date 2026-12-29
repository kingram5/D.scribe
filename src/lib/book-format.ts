import type { Chapter } from "@/types";

/** What kind of book this is (projects.book_format, migration 039). */
export const BOOK_FORMATS = ["chapters", "devotional", "collection", "story", "workbook"] as const;
export type BookFormat = (typeof BOOK_FORMATS)[number];

/** Story and Workbook are in the database already but not offered yet. */
export const FORMAT_CHOICES: { value: BookFormat; label: string; hint: string }[] = [
  { value: "chapters", label: "Chapters", hint: "One idea building from chapter to chapter." },
  { value: "devotional", label: "Devotional", hint: "Many short entries, each one complete on its own, grouped by theme." },
  { value: "collection", label: "Collection", hint: "Prayers, poems, essays or letters you've gathered, grouped by theme." },
];

export const isOfferedFormat = (v: unknown): v is BookFormat => FORMAT_CHOICES.some((f) => f.value === v);

/** A book of short entries. Anything unknown or missing is an ordinary chapters book. */
export const isEntryBook = (p: { book_format?: string | null } | null | undefined): boolean =>
  p?.book_format === "devotional" || p?.book_format === "collection";

export const MAX_THEME = 200;
/** A theme as it is stored: one line, or null for none. Undefined when it can't be used. */
export function cleanTheme(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim();
  return t.length > MAX_THEME ? undefined : t || null;
}

/** Entries as they are read and printed; any other book as it came. */
export function readingOrder<T extends Pick<Chapter, "chapter_number" | "theme">>(project: { book_format?: string | null } | null | undefined, chapters: T[]): T[] {
  return isEntryBook(project) ? groupByTheme(chapters).flatMap((g) => g.entries) : chapters;
}

export interface ThemeGroup<T> { theme: string | null; entries: T[] }

/**
 * The order a book of entries is read and printed in: entries without a theme
 * first (after a theme page they would look like part of it), then each theme
 * where its first entry stands. The foreword always leads.
 */
export function groupByTheme<T extends Pick<Chapter, "chapter_number" | "theme">>(entries: T[]): ThemeGroup<T>[] {
  const none: ThemeGroup<T> = { theme: null, entries: [] };
  const themes = new Map<string, ThemeGroup<T>>();
  for (const e of [...entries].sort((a, b) => a.chapter_number - b.chapter_number)) {
    const theme = e.chapter_number > 0 ? e.theme?.trim() || null : null;
    if (!theme) { none.entries.push(e); continue; }
    if (!themes.has(theme)) themes.set(theme, { theme, entries: [] });
    themes.get(theme)!.entries.push(e);
  }
  return [none, ...themes.values()].filter((g) => g.entries.length > 0);
}
