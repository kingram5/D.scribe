import type { Chapter } from "@/types";

/** What the board says when something is deleted, merged or brought back. */
export interface Ask {
  title: string;
  lines: string[];
  confirm: string;
  cancel: string;
}

export const isWritten = (c: Chapter) => c.status === "generated" || c.status === "edited";
export const chapterName = (c: Chapter) => (c.chapter_number === 0 ? "the foreword" : `Chapter ${c.chapter_number}`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** After "its": "its key point", "its 4 key points". */
const points = (n: number) => (n === 1 ? "key point" : `${n} key points`);
const quoted = (t: string) => `"${t.trim() || "Untitled"}"`;

/** Null when there is nothing in the chapter to lose: Undo is enough. */
export function askDeleteChapter(c: Chapter, chapterCount: number, suggested: boolean): Ask | null {
  const n = c.key_point_ids.length;
  if (suggested) {
    return n === 0 ? null : {
      title: `Remove ${quoted(c.title)}?`,
      lines: [`Its ${points(n)} won't be deleted. ${n === 1 ? "It goes" : "They go"} back to unsorted, to place another time.`],
      confirm: "Remove chapter", cancel: "Keep it",
    };
  }
  if (!isWritten(c) && n === 0 && !c.summary) return null;
  const kept = isWritten(c)
    ? `Its text${n ? `, every saved version and its ${points(n)}` : " and every saved version"} are kept in Deleted.`
    : `The chapter${n ? ` and its ${points(n)} are` : " is"} kept in Deleted.`;
  return {
    title: `Delete ${chapterName(c)}, ${quoted(c.title)}?`,
    lines: [
      `It comes out of your book${c.chapter_number > 0 && c.chapter_number < chapterCount ? ", and the chapters after it move up one number" : ""}.`,
      `${kept} You can restore it anytime.`,
    ],
    confirm: "Delete chapter", cancel: "Keep it",
  };
}

export function askMergeChapters(source: Chapter, target: Chapter): Ask {
  const lines = [`The title, summary and key points of ${chapterName(source)} move into ${chapterName(target)}.`];
  if (isWritten(source)) lines.push(`Its written text does not move. That text and its saved versions are kept in Deleted.`);
  if (isWritten(target)) lines.push(`The text of ${chapterName(target)} stays the same until you regenerate it.`);
  return { title: `Merge ${chapterName(source)} into ${chapterName(target)}?`, lines, confirm: "Merge chapters", cancel: "Cancel" };
}

export function askMergePoints(source: string, target: string): Ask {
  return { title: "Merge these two key points?", lines: [`${quoted(source)} and ${quoted(target)} become one note with everything from both.`], confirm: "Merge key points", cancel: "Cancel" };
}

export const saidChapterDeleted = (c: Chapter, suggested: boolean) =>
  suggested ? `Removed ${quoted(c.title)}.` : `${capital(chapterName(c))}, ${quoted(c.title)}, was deleted.${isWritten(c) ? " Its text is kept in Deleted." : ""}`;
export const saidPointDeleted = (title: string) => `Key point ${quoted(title)} was deleted.`;
export const saidMerged = (source: Chapter, target: Chapter) => `${capital(chapterName(source))} was merged into ${chapterName(target)}.${isWritten(source) ? " Its text is kept in Deleted." : ""}`;
export const saidRestored = (c: Chapter) => `${quoted(c.title)} is back as ${chapterName(c)}${isWritten(c) ? ", with its text and history" : ""}.`;
export const saidPointRestored = (title: string, c: Chapter) => `${quoted(title)} is back in ${chapterName(c)}.`;
