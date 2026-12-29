import { groupByTheme, isEntryBook } from "@/lib/book-format";
import type { BookDesign } from "@/lib/book-design";

/**
 * What to print, in order. A devotional or collection comes grouped by theme,
 * in the order the author sees it on the list; `themePage` is set on the entry
 * its theme's page goes before. Every other book is its chapters, as they came.
 */
export function printOrder<T extends { chapter_number: number; theme?: string | null }>(design: BookDesign | undefined, chapters: T[]) {
  const entryBook = isEntryBook(design);
  const pages = entryBook
    ? groupByTheme(chapters).flatMap(({ theme, entries }) => entries.map((chapter, i) => ({ chapter, theme, themePage: i === 0 ? theme : null })))
    : chapters.map((chapter) => ({ chapter, theme: null, themePage: null }));
  return { entryBook, pages };
}

/**
 * Kept text as paragraphs of lines, printed as typed: no marker is read, and
 * line breaks and indents stay. Word's own line and page breaks become ordinary
 * ones, and control characters no file format can hold are left out.
 */
export function keptParagraphs(content: string): string[][] {
  // eslint-disable-next-line no-control-regex
  const text = content.replace(/\r\n?|[\u000b\u000c\u2028]/g, "\n").replace(/[\u0000-\u0008\u000e-\u001f\ufffe\uffff]/g, "");
  return text.split("\n\n").map((p) => p.split("\n"));
}
