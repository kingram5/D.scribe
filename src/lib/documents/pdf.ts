import { DocumentError } from "./errors";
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
}
export interface PdfPage {
  width: number;
  lines: PdfLine[];
}

const MAX_PAGES = 3000;
const MAX_MS = 120_000;

type Item = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean };

export function itemsToLines(items: Item[]): PdfLine[] {
  const lines: PdfLine[] = [];
  let cur: PdfLine | null = null;
  const end = () => { if (cur?.text.trim()) lines.push({ ...cur, text: cur.text.trimEnd() }); cur = null; };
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

/** Page numbers and running titles: the same line, at the same height, at the edge of page after page. */
export function dropRunningLines(pages: PdfPage[]): PdfPage[] {
  let out = pages;
  for (const edge of ["first", "last"] as const) {
    for (let pass = 0; pass < 2; pass++) {
      const at = (p: PdfPage) => (edge === "first" ? p.lines[0] : p.lines[p.lines.length - 1]);
      const key = (l: PdfLine) => `${Math.round(l.y / 3)}|${l.text.replace(/\d+/g, "#").trim()}`;
      const seen = new Map<string, number>();
      for (const p of out) { const l = at(p); if (l && p.lines.length > 1) seen.set(key(l), (seen.get(key(l)) ?? 0) + 1); }
      const need = Math.max(3, out.length * 0.3);
      out = out.map((p) => {
        const l = at(p);
        return l && p.lines.length > 1 && (seen.get(key(l)) ?? 0) >= need ? { ...p, lines: p.lines.filter((x) => x !== l) } : p;
      });
    }
  }
  return out;
}

const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) * q)] ?? 0;

export function linesToText(rawPages: PdfPage[]): string {
  const pages = dropRunningLines(rawPages);
  const all = pages.flatMap((p) => p.lines);
  if (!all.length) return "";

  const gaps: number[] = [];
  for (const p of pages) for (let i = 1; i < p.lines.length; i++) {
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
        out += "\n\n";
        wrapped = false;
      } else if (meant || indented) {
        out += wrapped || prev.text.length > 80 || line.text.length > 80 ? "\n\n" : "\n";
        if (out.endsWith("\n\n")) wrapped = false;
      } else {
        wrapped = true;
        const split = /(\p{L}+)[-\u2010\u00AD]$/u.exec(out);
        const rest = /^\p{Ll}+/u.exec(line.text)?.[0];
        if (split && rest) {
          // "bap-" + "tism": one word if the book also prints it whole. Otherwise the hyphen stays.
          if (out.endsWith("\u00AD") || joined.has((split[1] + rest).toLowerCase())) out = out.slice(0, -1);
        } else if (!/[\u2014\u2013]$/.test(out)) {
          out += " ";
        }
      }
      out += line.text;
      prev = line;
      prevPage = page;
    });
  }
  return out;
}

type PdfJs = typeof import("pdfjs-dist");

export async function readPdf(bytes: Uint8Array): Promise<{ text: string; skippedPages: number[] }> {
  // The "legacy" build is the one made for older phones.
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as PdfJs;
  const thread = typeof window === "undefined" ? null
    : new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const worker = thread ? new pdfjs.PDFWorker({ port: thread as unknown as null }) : undefined;
  const task = pdfjs.getDocument({ data: bytes, worker, verbosity: 0, disableFontFace: true, useSystemFonts: false, useWasm: false, enableXfa: false });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DocumentError("damaged")), MAX_MS); });
  const broken = new Promise<never>((_, reject) => { thread?.addEventListener("error", () => reject(new DocumentError("damaged"))); });
  try {
    return await Promise.race([readPages(pdfjs, task.promise), tooSlow, broken]);
  } catch (err) {
    if (err instanceof DocumentError) throw err;
    throw new DocumentError((err as Error)?.name === "PasswordException" ? "password" : "damaged");
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => {});
    thread?.terminate();
  }
}

async function readPages(pdfjs: PdfJs, opening: ReturnType<PdfJs["getDocument"]>["promise"]) {
  const doc = await opening;
  if (doc.numPages > MAX_PAGES) throw new DocumentError("too_long");
  const pictures = new Set<number>([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject]);
  const pages: PdfPage[] = [];
  const skippedPages: number[] = [];
  let chars = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const lines = itemsToLines(content.items.filter((it): it is Extract<typeof it, { str: string }> => "str" in it));
    pages.push({ width: page.getViewport({ scale: 1 }).width, lines });
    chars += lines.reduce((s, l) => s + l.text.length, 0);
    if (chars > DOCUMENT_LIMITS.maxTextBytes) throw new DocumentError("too_long");
    if (!lines.length && (await page.getOperatorList()).fnArray.some((f) => pictures.has(f))) skippedPages.push(n);
    page.cleanup();
  }
  if (!chars) throw new DocumentError(skippedPages.length ? "scanned" : "empty");
  const text = linesToText(pages);
  // Fonts with no letter map come out as private symbols, not words.
  if ((text.match(/[\uE000-\uF8FF\uFFFD\u0000-\u0008]/g)?.length ?? 0) > text.length * 0.2) throw new DocumentError("unreadable");
  return { text, skippedPages };
}
