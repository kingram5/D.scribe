import { cleanTheme } from "@/lib/book-format";

/**
 * Finished writing in, pieces out. No model: the same text always splits the
 * same way, every word lands in exactly one title or body, and the author checks
 * the result before anything is saved. There is no limit on the number of
 * pieces; a text too big to save is refused whole, never cut.
 */
export interface Piece {
  /** What the entry will be called. */
  title: string;
  theme: string;
  /** The author's text, untouched apart from blank lines at its ends. */
  content: string;
  /** The line of the text the title was taken from, so joining can put it back. */
  heading: string | null;
  /** What stood between the piece before and this one. */
  gap: string;
}

export const MAX_WRITING_CHARS = 2_000_000;
export const MAX_PIECES = 2_000;
export const MAX_TITLE = 300;

interface Line { text: string; start: number; end: number }

const isBlank = (l: Line | undefined) => !l || l.text.trim() === "";
const MD = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
/** A line that only divides: ---, ***, * * *, ___, ===, ~~~, • • • */
const RULE = /^[ \t]*([-*_=~•#])(?:[ \t]*\1){2,}[ \t]*$/;
const LABEL = /^[ \t]*(?:(?:day|week|prayer|devotion(?:al)?|entry|poem|psalm|letter|essay|meditation|reflection|reading|part|no\.?|number)[ \t]*(?:#[ \t]*)?(?:\d{1,4}|[ivxlc]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b[ \t]*(?:[:.)–—-].*)?|\d{1,4}[.):][ \t]+\S.*|\d{1,4}[.)]?)[ \t]*$/i;
const GREETING = /^(dear\b.*|amen|lord|god|father|jesus|father god|lord god|lord jesus|heavenly father|dear god)$/i;

function toLines(text: string): Line[] {
  const out: Line[] = [];
  let at = 0;
  for (const t of text.split("\n")) { out.push({ text: t, start: at, end: at + t.length }); at += t.length + 1; }
  return out;
}

/** Short, on a line of its own, and not a sentence: how people title a piece without marking it. */
function looksLikeTitle(lines: Line[], i: number): boolean {
  const t = lines[i].text.trim();
  if (!t || t.length > 60 || !isBlank(lines[i - 1]) || !isBlank(lines[i + 1])) return false;
  if (/[.!?…]["”’)]?\s/.test(t)) return false; // more than one sentence
  return /^[\p{Lu}\p{N}"'“‘(]/u.test(t) && !/[.,;:!?…]["'”’)]?$/.test(t) && !GREETING.test(t) && !RULE.test(t);
}

/** Drop blank lines from both ends. Spaces that indent the first line stay. */
const trimBlank = (s: string) => s.replace(/^(?:[ \t]*\n)+/, "").replace(/\s+$/, "");
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** Something to call a piece that has no title: its own opening words. The text keeps them. */
export function openingWords(content: string): string {
  const first = oneLine(content.split("\n").find((l) => l.trim()) ?? "");
  if (first.length <= 48) return first.replace(/[,;:.\s]+$/, "") || "Untitled";
  const cut = first.slice(0, 48);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).replace(/[,;:.\s]+$/, "")}…`;
}

const clip = (title: string) => (title.length > MAX_TITLE ? title.slice(0, MAX_TITLE) : title);

/** A piece from a stretch of text; `first` is the title line when it has one. */
function make(content: string, heading: string | null, theme = "", gap = "\n\n"): Piece {
  const body = trimBlank(content);
  const name = heading === null ? "" : oneLine(MD.exec(heading)?.[2] ?? heading);
  // Too long to be a title: the line stays in the text, where none of it is lost.
  if (heading !== null && name.length > MAX_TITLE) return make(`${heading}${content}`, null, theme, gap);
  return { title: clip(name || openingWords(body)), theme, content: body, heading, gap };
}

/** Cut at title lines. What comes before the first one is a piece of its own. */
function cutAtTitles(text: string, lines: Line[], titles: number[]): Piece[] {
  const out: Piece[] = [];
  const before = text.slice(0, lines[titles[0]].start);
  if (before.trim()) out.push(make(before, null));
  titles.forEach((at, n) => {
    const end = n + 1 < titles.length ? lines[titles[n + 1]].start : text.length;
    out.push(make(text.slice(lines[at].end, end), lines[at].text));
  });
  return out;
}

/** A piece cut some other way still gets its first line as a title when it reads like one. */
function titled(chunk: string): Piece {
  const body = trimBlank(chunk);
  const lines = toLines(body);
  const own = lines.length > 1 && (MD.test(lines[0].text) || looksLikeTitle(lines, 0) || (LABEL.test(lines[0].text) && lines[0].text.trim().length <= 80));
  return own ? make(body.slice(lines[0].end), lines[0].text) : make(body, null);
}

/** Headings of two depths: the higher one, with nothing under it but more headings, is a theme. */
function cutAtHeadings(text: string, lines: Line[], at: number[]): Piece[] {
  const depth = (i: number) => MD.exec(lines[i].text)![1].length;
  const out: Piece[] = [];
  const before = text.slice(0, lines[at[0]].start);
  if (before.trim()) out.push(make(before, null));
  let theme = "";
  let themeDepth = 0;
  at.forEach((i, n) => {
    const next = at[n + 1];
    const under = text.slice(lines[i].end, next === undefined ? text.length : lines[next].start);
    if (themeDepth && depth(i) <= themeDepth) { theme = ""; themeDepth = 0; }
    const name = oneLine(MD.exec(lines[i].text)![2]);
    if (!under.trim() && next !== undefined && depth(next) > depth(i) && !themeDepth && cleanTheme(name)) {
      theme = name;
      themeDepth = depth(i);
      return;
    }
    out.push(make(under, lines[i].text, theme));
  });
  return out;
}

export function splitWriting(raw: string): Piece[] {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) return [];
  const lines = toLines(text);
  const all = lines.map((_, i) => i);

  const headings = all.filter((i) => MD.test(lines[i].text));
  if (headings.length > 1) return cutAtHeadings(text, lines, headings);

  // Lines that divide, or a page break. The dividing line itself is not text.
  if (all.some((i) => RULE.test(lines[i].text)) || text.includes("\f")) {
    const chunks: string[] = [];
    let from = 0;
    for (const l of lines) if (RULE.test(l.text)) { chunks.push(text.slice(from, l.start)); from = l.end; }
    chunks.push(text.slice(from));
    const parts = chunks.flatMap((c) => c.split("\f")).filter((c) => c.trim());
    if (parts.length > 1) return parts.map(titled);
  }

  const labels = all.filter((i) => LABEL.test(lines[i].text) && lines[i].text.trim().length <= 80 && isBlank(lines[i - 1]) && !isBlank(lines.slice(i + 1).find((l) => l.text.trim())));
  if (labels.length > 1) return cutAtTitles(text, lines, labels);

  // Two or more empty lines in a row.
  const wide = text.split(/\n[ \t]*\n[ \t]*\n\s*?(?=[^\n]*\S)/).filter((c) => c.trim());
  if (wide.length > 1) return wide.map(titled);

  const names = all.filter((i) => looksLikeTitle(lines, i) && !all.slice(i + 1).every((j) => isBlank(lines[j])));
  if (names.length > 1) return cutAtTitles(text, lines, names);

  // Prayers one after another: each ends in Amen.
  const amens = text.split(/(?<=(?:^|[\s,.;:!?*_"“])amen[.!]?["”*_]*)[ \t]*\n[ \t]*\n\s*/i).filter((c) => c.trim());
  if (amens.length > 1) return amens.map(titled);

  return [titled(text)];
}

/** Where a piece can be cut by hand: between paragraphs, or between lines if it has only one. */
export function splitPoints(content: string): number[] {
  const at = (re: RegExp) => [...content.matchAll(re)].map((m) => m.index).filter((i) => content.slice(0, i).trim() && content.slice(i).trim());
  const paragraphs = at(/\n[ \t]*\n/g);
  return paragraphs.length ? paragraphs.filter((p, n) => n === 0 || content.slice(paragraphs[n - 1], p).trim()) : at(/\n/g);
}

/** Cut a piece in two. Only empty lines sit at the cut, and `gap` remembers them. */
export function splitPiece(piece: Piece, at: number): [Piece, Piece] {
  const first = content(piece, 0, at);
  const rest = piece.content.slice(first.length);
  const second = trimBlank(rest);
  return [
    { ...piece, content: first },
    { title: clip(openingWords(second)), theme: piece.theme, content: second, heading: null, gap: rest.slice(0, rest.length - second.length) },
  ];
}
const content = (p: Piece, from: number, to: number) => p.content.slice(from, to).replace(/\s+$/, "");

/** Put a piece onto the end of the one before it. A title that was a line of the text goes back in. */
export function joinPieces(a: Piece, b: Piece): Piece {
  const tail = b.heading === null ? b.content : b.content ? `${b.heading}\n\n${b.content}` : b.heading;
  return { ...a, content: a.content ? `${a.content}${b.gap || "\n\n"}${tail}` : tail };
}

export const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;

export interface EntryInput { id: string; title: string; theme: string | null; content: string; word_count: number }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Check what the browser sent. An error means nothing is saved: it is never trimmed to fit. */
export function readEntries(body: unknown): { entries: EntryInput[] } | { error: string } {
  const list = (body as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(list) || list.length === 0) return { error: "There is nothing to add." };
  if (list.length > MAX_PIECES) return { error: `That's ${list.length.toLocaleString("en-US")} pieces. Add up to ${MAX_PIECES.toLocaleString("en-US")} at a time.` };
  const seen = new Set<string>();
  const entries: EntryInput[] = [];
  let size = 0;
  for (const [i, row] of (list as Record<string, unknown>[]).entries()) {
    const where = `Piece ${i + 1}`;
    if (!row || typeof row.id !== "string" || !UUID.test(row.id) || seen.has(row.id)) return { error: `${where} couldn't be read. Reload the page and try again.` };
    seen.add(row.id);
    if (typeof row.content !== "string" || !row.content.trim()) return { error: `${where} has no text. Join it to another piece or remove it.` };
    if (typeof row.title !== "string" || !row.title.trim()) return { error: `${where} needs a title.` };
    if (row.title.trim().length > MAX_TITLE) return { error: `The title of piece ${i + 1} is too long.` };
    const theme = cleanTheme(row.theme ?? null);
    if (theme === undefined) return { error: `The theme of piece ${i + 1} is too long.` };
    // Postgres can't store this character in text; nobody types it.
    if (row.content.includes("\u0000") || row.title.includes("\u0000")) return { error: `${where} holds a character we can't store. Paste it as plain text.` };
    size += row.content.length;
    entries.push({ id: row.id, title: row.title.trim(), theme, content: row.content, word_count: countWords(row.content) });
  }
  if (size > MAX_WRITING_CHARS) return { error: "That's more writing than we can save at once. Add it in two or three parts." };
  return { entries };
}

/** Text out of a .txt or .md file. Word still saves .txt in an older encoding, curly quotes and all. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
