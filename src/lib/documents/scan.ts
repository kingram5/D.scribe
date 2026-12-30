import { DOCUMENT_SPEAKER, type SpeakerMap } from "@/lib/speakers";
import type { TranscriptSegment } from "@/types";

/**
 * Photos and scanned pages, read one page at a time and paid for one page at a
 * time. The list of pages already read sits in the same transcripts row as
 * their words, so one update writes both or neither: a page can never be paid
 * for without its words being there, or be charged a second time.
 *
 * It lives inside speaker_map, not in the segments, because the transcript step
 * rewrites segments every time the author edits or deletes a paragraph.
 */
export interface Scan {
  /** Changes on every save. A save only lands if this is still what it read. */
  rev: string;
  /** Every page of the file that is a picture. */
  pages: number[];
  /** Pages whose words were saved. */
  read: number[];
  /** Pages with nothing written on them. */
  blank: number[];
}

/** Flat price of a page that comes back with words. Shown to the writer before they press the button. */
export const INK_PER_PAGE = 1;

export const SCAN_LIMITS = {
  /** Picture pages read from one file. */
  maxPages: 50,
  /** Long side of the picture sent, in pixels: the most the model looks at. */
  maxSide: 1568,
  /** One JPEG. Vercel stops a request at about 4.5 MB, and base64 adds a third. */
  maxPictureBytes: 3_000_000,
} as const;

export const scanOf = (map: SpeakerMap | null | undefined): Scan | null => map?.[DOCUMENT_SPEAKER]?.scan ?? null;

/** The same labels, with this scan in them. */
export const withScan = (map: SpeakerMap | null | undefined, scan: Scan): SpeakerMap => ({
  ...map,
  [DOCUMENT_SPEAKER]: { ...(map?.[DOCUMENT_SPEAKER] ?? { role: "author" }), scan },
});

/** What a transcripts row must hold for an update based on `rev` to still be safe. */
export const heldRev = (rev: string) => ({ [DOCUMENT_SPEAKER]: { scan: { rev } } });

/** Pages still to read, in page order. */
export function pagesLeft(scan: Pick<Scan, "pages" | "read" | "blank">): number[] {
  const done = new Set([...scan.read, ...scan.blank]);
  return scan.pages.filter((p) => !done.has(p));
}

const inOrder = (pages: number[]) => [...new Set(pages)].sort((a, b) => a - b);

/** `alsoBlank`: pages found empty before the file had a row to note them in. */
export function markPage(scan: Scan, page: number, as: "read" | "blank", rev: string, alsoBlank: number[] = []): Scan {
  const next = { ...scan, rev, pages: inOrder([...scan.pages, page]), [as]: inOrder([...scan[as], page]) };
  return { ...next, blank: inOrder([...next.blank, ...alsoBlank]).filter((p) => !next.read.includes(p)) };
}

/** Put a page's paragraphs before the first paragraph of any later page. */
export function insertPage(segments: TranscriptSegment[], page: number, added: TranscriptSegment[]): TranscriptSegment[] {
  const at = segments.findIndex((s) => (s.page ?? 0) > page);
  const tagged = added.map((s) => ({ ...s, page }));
  return at < 0 ? [...segments, ...tagged] : [...segments.slice(0, at), ...tagged, ...segments.slice(at)];
}

/**
 * After the whole text was edited in one box, give each paragraph its page
 * back: an unchanged one keeps its own, a changed one takes the page before it.
 */
export function keepPages(before: TranscriptSegment[], after: TranscriptSegment[]): TranscriptSegment[] {
  if (!before.some((s) => s.page)) return after;
  let from = 0;
  let page = before[0].page;
  return after.map((s) => {
    const same = before.findIndex((b, i) => i >= from && b.text === s.text);
    if (same >= 0) {
      page = before[same].page;
      from = same + 1;
    }
    return page ? { ...s, page } : s;
  });
}

/** Typed pages of a part-scanned PDF: a run of text, and the page it starts on. */
export interface DocumentPart {
  page: number;
  text: string;
}

export const isPageNumber = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3000;

export const isParts = (v: unknown): v is DocumentPart[] =>
  Array.isArray(v) && v.length > 0 && v.length <= SCAN_LIMITS.maxPages + 1
  && v.every((p, i) => isPageNumber(p?.page) && typeof p.text === "string" && (i === 0 || p.page > v[i - 1].page));

/** Picture pages, in order, each once. */
export const isPageList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length > 0 && v.length <= SCAN_LIMITS.maxPages && v.every((p, i) => isPageNumber(p) && (i === 0 || p > v[i - 1]));
