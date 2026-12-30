import { DocumentError } from "./errors";
import { toJpeg } from "./picture";
import { type DocumentPart, SCAN_LIMITS } from "./scan";
import { DOCUMENT_LIMITS } from "./text";

/**
 * Text from a PDF. A PDF stores printed lines, not paragraphs, so the
 * paragraphs are worked out from where the lines sit. The words and their
 * order are never changed; only the breaks between lines are a judgement.
 */

export interface PdfLine {
  text: string;
  x: number;
  right: number;
  /** Baseline, measured up from the bottom of the page. */
  y: number;
  size: number;
  /** The file itself has a space after this line's last letter. */
  spaced?: boolean;
}
export interface PdfPage {
  width: number;
  lines: PdfLine[];
}

const MAX_PAGES = 3000;
const MAX_MS = 120_000;
/** Finding out what is drawn on a page means opening its pictures, so only for so long. */
const MAX_PICTURE_MS = 15_000;
/** A page with words is still called a picture when one covers this much of it. */
const MOSTLY = 0.5;
/** Handwriting drawn as strokes, or words turned into shapes: more lines than a border or a ruled page has. */
const MANY_STROKES = 40;

type Item = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean };

export function itemsToLines(items: Item[]): PdfLine[] {
  const lines: PdfLine[] = [];
  let cur: PdfLine | null = null;
  const end = () => { if (cur?.text.trim()) lines.push({ ...cur, text: cur.text.trimEnd(), spaced: /\s$/.test(cur.text) }); cur = null; };
  for (const it of items) {
    if (it.str) {
      const [, , c, d, x, y] = it.transform;
      const size = Math.hypot(c, d) || it.height || 10;
      if (cur && it.str.trim() && Math.abs(y - cur.y) > Math.max(size, cur.size) * 0.6) end();
      if (!cur) {
        if (it.str.trim()) cur = { text: it.str.trimStart(), x, right: x + it.width, y, size };
      } else {
        cur.text += it.str;
        if (it.str.trim()) { cur.right = Math.max(cur.right, x + it.width); cur.size = Math.max(cur.size, size); }
      }
    }
    if (it.hasEOL) end();
  }
  end();
  return lines;
}

const PAGE_NUMBER = /^(?:page\s*)?[-\u2013\u2014|\s]*\d+[-\u2013\u2014|\s]*(?:(?:of|\/)\s*\d+)?$/i;

/**
 * Page numbers and running titles, printed at the same height on page after
 * page. Only a bare page number, or a line in smaller type than the book, is
 * taken out: "Day 1", "Day 2" or "Dear Sarah," opening every page is the
 * author's own words and stays.
 */
export function dropRunningLines(pages: PdfPage[]): PdfPage[] {
  let out = pages;
  const bodySize = quantile(pages.flatMap((p) => p.lines.map((l) => l.size)), 0.5);
  const isFurniture = (l: PdfLine) => PAGE_NUMBER.test(l.text.trim()) || l.size < bodySize * 0.95;
  for (const edge of ["first", "last"] as const) {
    for (let pass = 0; pass < 2; pass++) {
      const at = (p: PdfPage) => (edge === "first" ? p.lines[0] : p.lines[p.lines.length - 1]);
      const key = (l: PdfLine) => `${Math.round(l.y / 3)}|${l.text.replace(/\d+/g, "#").trim()}`;
      const seen = new Map<string, number>();
      for (const p of out) { const l = at(p); if (l && p.lines.length > 1 && isFurniture(l)) seen.set(key(l), (seen.get(key(l)) ?? 0) + 1); }
      const need = Math.max(3, out.length * 0.3);
      out = out.map((p) => {
        const l = at(p);
        return l && p.lines.length > 1 && isFurniture(l) && (seen.get(key(l)) ?? 0) >= need ? { ...p, lines: p.lines.filter((x) => x !== l) } : p;
      });
    }
  }
  return out;
}

const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * q)] ?? 0;

/** Put a wrapped line back after the one above: a space, unless the printer broke inside a word. */
function joinWrapped(above: string, below: string, spaced: boolean, wholeWords: Set<string>): string {
  // Soft hyphen: only ever shown where a word is split.
  if (above.endsWith("\u00AD")) return above.slice(0, -1) + below;
  const split = /([\p{L}\p{N}]+)[-\u2010\u2011]$/u.exec(above.slice(-400));
  if (split) {
    // "bap-" + "tism": one word if the book also prints it whole. Otherwise the hyphen stays.
    const rest = /^\p{Ll}+/u.exec(below)?.[0];
    if (rest && wholeWords.has((split[1] + rest).toLowerCase())) return above.slice(0, -1) + below;
    // "first- and second-hand"
    if (!spaced && !/^(?:and|or|to)\b/.test(below)) return above + below;
  }
  if (spaced) return `${above} ${below}`;
  // "him\u2014not" closes up; "him \u2014 not" keeps its space.
  if (/\S[\u2014\u2013]$/.test(above.slice(-2)) || /^[\u2014\u2013]\S/.test(below)) return above + below;
  // Chinese and Japanese put no spaces between words.
  const cjk = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\u3000-\u303F\uFF00-\uFFEF]/u;
  if (cjk.test(above.slice(-1)) && cjk.test(below[0])) return above + below;
  return `${above} ${below}`;
}

export function linesToText(rawPages: PdfPage[]): string {
  return pagesToText(dropRunningLines(rawPages));
}

/** `book` is every typed page, so a short run between two pictures is still judged by the book's own margins and spacing. */
function pagesToText(pages: PdfPage[], book = pages): string {
  const all = book.flatMap((p) => p.lines);
  if (!pages.some((p) => p.lines.length)) return "";

  const gaps: number[] = [];
  for (const p of book) for (let i = 1; i < p.lines.length; i++) {
    const g = (p.lines[i - 1].y - p.lines[i].y) / p.lines[i - 1].size;
    if (g > 0.6) gaps.push(g);
  }
  const lineGap = quantile(gaps, 0.25);

  // How far right a full line reaches. In a book of prose many lines get there;
  // in a book of poems hardly any do, so the page's own margin is used instead.
  const widest = Math.max(...all.map((l) => l.right));
  const leftmost = Math.min(...all.map((l) => l.x));
  const full = all.filter((l) => l.right > widest - (widest - leftmost) * 0.12).length;
  const prose = full >= all.length * 0.25;

  const joined = new Set(all.flatMap((l) => l.text.toLowerCase().match(/\p{L}+/gu) ?? []));

  // Joining a line only looks at the last few letters before it, so finished text is set
  // aside. Searching or copying the whole book for every line froze the page for a minute.
  const done: string[] = [];
  let out = "";
  let wrapped = false; // the current paragraph already runs over more than one line
  let prev: PdfLine | null = null;
  let prevPage: PdfPage | null = null;
  for (const page of pages) {
    const colRight = page.lines.map((l) => {
      const right = Math.max(...page.lines.filter((o) => Math.abs(o.x - l.x) < l.size * 3).map((o) => o.right));
      const beside = page.lines.filter((o) => o.x > right).length;
      return beside >= 5 ? right : prose ? widest : Math.max(widest, page.width - leftmost);
    });
    page.lines.forEach((line, i) => {
      if (!prev) { out = line.text; prev = line; prevPage = page; return; }
      const edge = prevPage === page ? colRight[i - 1] : prose ? widest : Math.max(widest, page.width - leftmost);
      const first = line.text.split(/\s/)[0];
      const firstWidth = ((line.right - line.x) * first.length) / line.text.length * 1.25; // a guess, so guess wide
      // If the next word would have fitted on the line above, the break was meant.
      const meant = prev.right + prev.size * 0.25 + firstWidth <= edge;
      const next = page.lines[i + 1];
      const indented = line.x - prev.x > line.size * 0.8 && (!next || line.x - next.x > line.size * 0.8) && /[.!?:"”’)…]$/.test(prev.text);
      const gap = (prev.y - line.y) / prev.size;
      const newFlow = prevPage !== page || gap <= 0;
      const apart = !newFlow && (gap > lineGap * 1.25 || Math.max(line.size / prev.size, prev.size / line.size) > 1.15);

      if (apart) {
        out += "\n\n" + line.text;
        wrapped = false;
      } else if (meant || indented) {
        const paragraph = wrapped || prev.text.length > 80 || line.text.length > 80;
        out += (paragraph ? "\n\n" : "\n") + line.text;
        if (paragraph) wrapped = false;
      } else {
        wrapped = true;
        out = joinWrapped(out, line.text, !!prev.spaced, joined);
      }
      if (out.length > 5000) { done.push(out.slice(0, -500)); out = out.slice(-500); }
      prev = line;
      prevPage = page;
    });
  }
  return done.join("") + out;
}

type PdfJs = typeof import("pdfjs-dist");
type PDFDocumentProxy = import("pdfjs-dist").PDFDocumentProxy;

export interface PdfText {
  /** Every typed page. Empty when the whole file is pictures. */
  text: string;
  /** Pages that are pictures, in order. */
  picturePages: number[];
  /** Pages that are mostly a picture but carry some text too: a scanner app's guess at the words, or a typed footer. */
  textPictures: number[];
  /** Pages with text from this one on were not looked at, for lack of time. */
  uncheckedFrom?: number;
  /** The typed pages, broken where one of these picture pages comes between them. */
  partsAround: (picturePages: number[]) => DocumentPart[];
}

type Matrix = ArrayLike<number>;
const times = (m: Matrix, n: Matrix): number[] => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** What is drawn on a page besides its letters: how much of it pictures cover (0 to 1), and how many lines and shapes. */
export function drawnOn(ops: { fnArray: number[]; argsArray: unknown[] }, OPS: PdfJs["OPS"], view: number[]): { cover: number; strokes: number } {
  let at: number[] = [1, 0, 0, 1, 0, 0];
  const saved: number[][] = [];
  let area = 0;
  let strokes = 0;
  // A picture fills the square from 0,0 to 1,1, wherever the page has moved it to.
  const picture = (m: Matrix) => {
    const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]];
    const ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
    const w = Math.min(Math.max(...xs), view[2]) - Math.max(Math.min(...xs), view[0]);
    const h = Math.min(Math.max(...ys), view[3]) - Math.max(Math.min(...ys), view[1]);
    if (w > 0 && h > 0) area += w * h;
  };
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i] as never[];
    if (fn === OPS.save) saved.push(at);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) at = saved.pop() ?? at;
    else if (fn === OPS.transform) at = times(at, args as unknown as Matrix);
    else if (fn === OPS.paintFormXObjectBegin) { saved.push(at); if (args?.[0]) at = times(at, args[0]); }
    else if (fn === OPS.constructPath) strokes++;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject || fn === OPS.paintSolidColorImageMask) picture(at);
    // Pictures cut into strips or tiles are handed over in one go.
    else if (fn === OPS.paintInlineImageXObjectGroup) for (const t of args[1] as { transform: Matrix }[]) picture(times(at, t.transform));
    else if (fn === OPS.paintImageMaskXObjectGroup) for (const t of args[0] as { transform: Matrix }[]) picture(times(at, t.transform));
    else if (fn === OPS.paintImageXObjectRepeat || fn === OPS.paintImageMaskXObjectRepeat) {
      const mask = fn === OPS.paintImageMaskXObjectRepeat;
      const [a, b, c, d] = mask ? args.slice(1, 5) : [args[1], 0, 0, args[2]];
      const spots = args[mask ? 5 : 3] as ArrayLike<number>;
      for (let s = 0; s + 1 < spots.length; s += 2) picture(times(at, [a, b, c, d, spots[s], spots[s + 1]]));
    }
  });
  return { cover: Math.min(1, area / Math.max(1, (view[2] - view[0]) * (view[3] - view[1]))), strokes };
}

/** Open a PDF, use it, and always put everything away again. */
async function withPdf<T>(bytes: Uint8Array, maxMs: number, use: (pdfjs: PdfJs, doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  // The "legacy" build is the one made for older phones.
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as PdfJs;
  const thread = typeof window === "undefined" ? null
    : new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const worker = thread ? new pdfjs.PDFWorker({ port: thread as unknown as null }) : undefined;
  const task = pdfjs.getDocument({ data: bytes, worker, verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, useWasm: false, enableXfa: false,
    // JPEG 2000 pictures (common in scans from libraries) need one more decoder, fetched only when a page has one.
    ...(typeof window === "undefined" ? {} : { wasmUrl: `${window.location.origin}/pdfjs/` }) });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DocumentError("damaged")), maxMs); });
  const broken = new Promise<never>((_, reject) => { thread?.addEventListener("error", () => reject(new DocumentError("damaged"))); });
  try {
    return await Promise.race([task.promise.then((doc) => use(pdfjs, doc)), tooSlow, broken]);
  } catch (err) {
    if (err instanceof DocumentError) throw err;
    throw new DocumentError((err as Error)?.name === "PasswordException" ? "password" : "damaged");
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => {});
    thread?.terminate();
  }
}

export const readPdf = (bytes: Uint8Array): Promise<PdfText> => withPdf(bytes, MAX_MS, readPages);

async function readPages(pdfjs: PdfJs, doc: PDFDocumentProxy): Promise<PdfText> {
  if (doc.numPages > MAX_PAGES) throw new DocumentError("too_long");
  const drawn = async (n: number) => {
    const page = await doc.getPage(n);
    const found = drawnOn(await page.getOperatorList(), pdfjs.OPS, page.view);
    page.cleanup();
    return found;
  };
  const pages: PdfPage[] = [];
  const wordless: number[] = [];
  const picturePages: number[] = [];
  let chars = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const lines = itemsToLines(content.items.filter((it): it is Extract<typeof it, { str: string }> => "str" in it));
    pages.push({ width: page.getViewport({ scale: 1 }).width, lines });
    chars += lines.reduce((s, l) => s + l.text.length, 0);
    if (chars > DOCUMENT_LIMITS.maxTextBytes) throw new DocumentError("too_long");
    if (!lines.length) wordless.push(n);
    page.cleanup();
  }
  const until = Date.now() + MAX_PICTURE_MS;
  for (const n of wordless) {
    // Out of time: call the rest pictures. One that turns out blank isn't charged for.
    if (Date.now() > until) { picturePages.push(n); continue; }
    const { cover, strokes } = await drawn(n);
    if (cover > 0 || strokes >= MANY_STROKES) picturePages.push(n);
    // Too many to read whatever the rest are, so stop looking.
    if (!chars && picturePages.length > SCAN_LIMITS.maxPages) throw new DocumentError("scan_too_long");
  }
  if (!chars) {
    if (!picturePages.length) throw new DocumentError("empty");
    if (picturePages.length > SCAN_LIMITS.maxPages) throw new DocumentError("scan_too_long");
    return { text: "", picturePages, textPictures: [], partsAround: () => [] };
  }
  const typed = dropRunningLines(pages);
  const text = pagesToText(typed);
  // Fonts with no letter map come out as private symbols, not words.
  if ((text.match(/[\uE000-\uF8FF\uFFFD\u0000-\u0008]/g)?.length ?? 0) > text.length * 0.2) throw new DocumentError("unreadable");

  // The words on a page are not always the words you see on it.
  const textPictures: number[] = [];
  let uncheckedFrom: number | undefined;
  const checkUntil = Date.now() + MAX_PICTURE_MS;
  for (let n = 1; n <= doc.numPages; n++) {
    if (!pages[n - 1].lines.length) continue;
    if (Date.now() > checkUntil) { uncheckedFrom = n; break; }
    if ((await drawn(n)).cover >= MOSTLY) textPictures.push(n);
  }
  return { text, picturePages, textPictures, uncheckedFrom, partsAround: (around) => splitAt(typed, around) };
}

export function splitAt(typed: PdfPage[], picturePages: number[]): DocumentPart[] {
  const parts: DocumentPart[] = [];
  let from = 0;
  for (const cut of [...picturePages, typed.length + 1]) {
    const run = typed.slice(from, cut - 1); // page numbers start at 1
    const text = pagesToText(run, typed);
    if (text) parts.push({ page: from + 1 + run.findIndex((p) => p.lines.length), text });
    from = cut;
  }
  return parts;
}

/**
 * Draw the picture pages one at a time, and hand each to `use` before the next
 * is drawn, so a long scan never sits in a phone's memory. `use` says whether
 * to go on.
 */
export async function drawPdfPages(bytes: Uint8Array, pages: number[], use: (page: number, picture: Blob | null) => Promise<boolean>): Promise<void> {
  await withPdf(bytes, 2 ** 31 - 1, async (_, doc) => {
    for (const n of pages) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SCAN_LIMITS.maxSide / Math.max(size.width, size.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      // "print": draws straight away. The other way waits for the screen, and stops when the tab is hidden.
      await page.render({ canvas, viewport, background: "#ffffff", intent: "print" }).promise;
      const picture = await toJpeg(canvas);
      page.cleanup();
      if (!(await use(n, picture))) return;
    }
  });
}
