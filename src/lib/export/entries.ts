import { isEntryBook } from "@/lib/book-format";
import type { BookDesign } from "@/lib/book-design";
import { readStamp } from "@/lib/entries/draft";

interface Printed {
  chapter_number: number;
  title: string;
  theme?: string | null;
  status?: string;
  content: { generation_params?: unknown };
}

/**
 * What to print, in order. A book of prayers comes grouped by theme, in the
 * order the author sees on the list; `themePage` is set on the prayer its
 * theme's page goes before, and `asIs` on words that print as they were said.
 * Every other book is its chapters, as they came.
 */
export function printOrder<T extends Printed>(design: BookDesign | undefined, chapters: T[]) {
  const entryBook = isEntryBook(design);
  if (!entryBook) return { entryBook, contents: [], pages: chapters.map((chapter) => ({ chapter, theme: null as string | null, themePage: null as string | null, asIs: false })) };
  const page = (chapter: T, theme: string | null, themePage: string | null) =>
    ({ chapter, theme, themePage, asIs: chapter.status !== "edited" && readStamp(chapter.content.generation_params)?.how === "as_is" });
  const foreword = chapters.filter((c) => c.chapter_number < 1);
  const themes = new Map<string | null, T[]>();
  for (const c of chapters) if (c.chapter_number > 0) themes.set(c.theme ?? null, [...(themes.get(c.theme ?? null) ?? []), c]);
  return {
    entryBook,
    contents: [...themes].map(([theme, list]) => ({ theme, titles: list.map((c) => c.title) })),
    pages: [...foreword.map((c) => page(c, null, null)), ...[...themes].flatMap(([theme, list]) => list.map((c, i) => page(c, theme, i === 0 ? theme : null)))],
  };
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
