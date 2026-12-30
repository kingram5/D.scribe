import { problemMessage, short } from "./errors";
import type { ScannedPages } from "./read";
import { INK_PER_PAGE, pagesLeft, SCAN_LIMITS } from "./scan";

/** The browser's side of reading photos and scans: what is left to read, what it costs, and sending it. */

export interface PageWork {
  id: string;
  /** Every picture page of the file. A photo is page 1 of 1. */
  pages: number[];
  /** Pages still to read. Shrinks as they come back, so a second press only does the rest. */
  left: number[];
  /** A photo, already upright and small. A PDF's pages are drawn when they are needed. */
  photo?: Blob | null;
  /** The writer turned this photo themselves, so it isn't checked. Degrees clockwise. */
  turn?: number;
  /** When the first of its pages was first sent, so a photo that failed still lands where it was on the list. */
  since?: number;
}

export const pagePrice = (pages: number) => `${pages} ${pages === 1 ? "page" : "pages"}, ${pages * INK_PER_PAGE} Ink`;

/** 2, 5 to 9, 12 */
export function pageRanges(pages: number[]): string {
  const runs: [number, number][] = [];
  for (const p of pages) {
    const last = runs[runs.length - 1];
    if (last && p === last[1] + 1) last[1] = p;
    else runs.push([p, p]);
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a} to ${b}`)).join(", ");
}

const thePages = (pages: number[]) => `${pages.length === 1 ? "page" : "pages"} ${pageRanges(pages)}`;

/** What the writer is told about PDF pages that are mostly a picture but carry text. `button` changes it. */
export function textPagesMessage(at: { pages: number[]; uncheckedFrom?: number; canRead: boolean; reading: boolean }): { text: string; button: string } {
  const { pages, uncheckedFrom, canRead, reading } = at;
  const n = pages.length;
  const one = n === 1;
  const unchecked = uncheckedFrom ? ` We didn't have time to check the pages from ${uncheckedFrom} on for pictures. Their text is used.` : "";
  if (!n) return { text: unchecked.trim(), button: "" };
  const Pages = thePages(pages).replace("p", "P");
  if (reading) return { text: `T.H.E.O. will read ${thePages(pages)} from the picture${one ? "" : "s"}, in place of the text already there.${unchecked}`, button: canRead ? "Use the text already there, free" : "" };
  const used = `${Pages} ${one ? "is mostly a picture" : "are mostly pictures"} with some text already there. We use that text, free. Any handwriting ${one ? "on it" : "on them"} is left out.`;
  if (!canRead && n > SCAN_LIMITS.maxPages) return { text: `${used} We can read up to ${SCAN_LIMITS.maxPages} picture pages from one file. To have these read, split the PDF into smaller ones.${unchecked}`, button: "" };
  return { text: used + unchecked, button: canRead ? `Read ${one ? "this page" : `these ${n} pages`} instead, ${n * INK_PER_PAGE} Ink` : "" };
}

/**
 * Photos picked together, as pages. A phone hands them over in the order they
 * were tapped. A computer's file window keeps no such order, so there they go
 * by name (IMG_9 before IMG_10). Other files stay where they are.
 */
export function photosInOrder<T extends { name: string }>(files: T[], isPhoto: (file: T) => boolean, tapped: boolean): T[] {
  if (tapped) return files;
  const photos = files.filter(isPhoto).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  return files.map((f) => (isPhoto(f) ? photos.shift()! : f));
}

/**
 * What this file still needs. Asks the server, so pages paid for before a
 * reload aren't priced again. `kept`: the file is in the book already, so which
 * of its pages are read as pictures was settled then.
 */
export async function pageWork(projectId: string, scan: Pick<ScannedPages, "id" | "pages">, photo?: Blob | null): Promise<PageWork & { kept: boolean }> {
  const res = await fetch(`/api/document/page?project_id=${encodeURIComponent(projectId)}&document_id=${scan.id}`);
  if (!res.ok) throw new Error(`Could not check the pages of a file (${res.status})`);
  const { read, blank, pages: saved } = (await res.json()) as { read: number[]; blank: number[]; pages: number[] | null };
  const pages = saved ?? scan.pages;
  return { id: scan.id, pages, left: pagesLeft({ pages, read, blank }), photo, kept: !!saved };
}

export const alreadyMessage = (fileName: string) => `${short(fileName)} is already in your transcripts, so there's nothing to add or pay for.`;

/** Null when there is enough Ink for every page about to be read. */
export async function shortOfInk(pages: number): Promise<string | null> {
  const res = await fetch("/api/ink");
  if (!res.ok) return "We couldn't check your Ink just now, so nothing was read. Try again.";
  const { balance, topup_ink } = (await res.json()) as { balance: number; topup_ink?: number };
  const have = Math.floor((Number(balance) + Number(topup_ink ?? 0)) * 100) / 100;
  const need = pages * INK_PER_PAGE;
  if (have >= need) return null;
  return `Reading ${pages === 1 ? "this page" : `these ${pages} pages`} takes ${need} Ink and you have ${have}. Nothing was read or charged. Add Ink, or remove some files.`;
}

type PageResult = { status: "read" | "blank" } | { message: string; stop: boolean };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function sendPage(projectId: string, fileName: string, work: PageWork, page: number, picture: Blob | null, blank: number[]): Promise<PageResult> {
  let base64: string | null = null; // null: an empty page, nothing to look at
  if (picture) {
    const bytes = new Uint8Array(await picture.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    base64 = btoa(binary);
  }
  work.since ??= Date.now();
  const body = JSON.stringify({ project_id: projectId, document_id: work.id, file_name: fileName, page, pages: work.pages, picture: base64, blank, waited_ms: Date.now() - work.since, turn: work.turn });

  let failed: PageResult = { message: "The connection dropped.", stop: true };
  // Safe to send twice: the server charges for a page once however often it is asked.
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await wait(1500);
    let res: Response;
    try {
      res = await fetch("/api/document/page", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    } catch {
      continue;
    }
    const reply = (await res.json().catch(() => null)) as { status?: "read" | "blank"; error?: string } | null;
    if (res.ok && reply?.status) return { status: reply.status };
    // 422: this page, not the others. Anything else would stop the next page too.
    failed = { message: reply?.error || "We couldn't read this page just now.", stop: res.status !== 422 };
    if (res.status < 500) return failed;
  }
  return failed;
}

/**
 * Read what is left of one file, in page order. Every page that comes back is
 * already saved in the book, so stopping halfway loses nothing.
 */
export async function readPages(
  projectId: string,
  file: File,
  work: PageWork,
  onPage: (done: number, total: number) => void,
): Promise<{ error: string; blank: number[] }> {
  const total = work.pages.length;
  const blank: number[] = [];
  const problems: string[] = [];
  const read = () => total - work.left.length;

  const one = async (page: number, picture: Blob | null): Promise<boolean> => {
    onPage(read(), total);
    const result: PageResult = await sendPage(projectId, file.name, work, page, picture, blank)
      .catch(() => ({ message: "We couldn't read this page just now.", stop: true }));
    if ("status" in result) {
      work.left = work.left.filter((p) => p !== page);
      if (result.status === "blank") blank.push(page);
      return true;
    }
    problems.push(total > 1 && !result.stop ? `Page ${page}: ${result.message}` : result.message);
    return !result.stop;
  };

  const todo = [...work.left];
  if (work.photo !== undefined) {
    await one(todo[0], work.photo);
  } else {
    try {
      const { drawPdfPages } = await import("./pdf");
      await drawPdfPages(new Uint8Array(await file.arrayBuffer()), todo, one);
    } catch (err) {
      console.error("Drawing a scanned page failed:", err);
      problems.push(problemMessage("damaged", file.name));
    }
  }

  if (!work.left.length) return { error: "", blank };
  const saved = total > 1 ? `${read()} of ${total} pages read and saved. ` : "";
  const again = total > 1 && read() ? " Press Transcribe to read the rest. You won't pay again for pages already read." : "";
  return { error: saved + problems.join(" ") + again, blank };
}

export const nothingMessage = (pages: number) => `We found no words on ${pages === 1 ? "this page" : "these pages"}. You weren't charged. Try a closer, brighter photo.`;

export const blankMessage = (pages: number[], fileName: string) =>
  pages.length === 1
    ? `We found no words on page ${pages[0]} of ${short(fileName)}, so you weren't charged for it.`
    : `We found no words on ${pages.length} pages of ${short(fileName)} (${pages.slice(0, 5).join(", ")}${pages.length > 5 ? "…" : ""}), so you weren't charged for them.`;
