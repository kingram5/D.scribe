import { createHash } from "crypto";
import { inflateRawSync } from "zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookDesign } from "@/lib/book-design";

/** Every string the PDF draws, with its page. */
const drawn = vi.hoisted(() => [] as { page: number; text: string; x: number; y: number; look: string }[]);
vi.mock("jspdf", async (orig) => {
  const real = await orig<{ default: new (o: object) => Record<string, unknown> }>();
  return { default: function (o: object) {
    const doc = new real.default(o) as unknown as { text: (t: string, x: number, y: number, ...r: unknown[]) => unknown; getFont: () => { fontStyle: string }; getCurrentPageInfo: () => { pageNumber: number } };
    const text = doc.text;
    doc.text = function (t, x, y, ...r) { drawn.push({ page: doc.getCurrentPageInfo().pageNumber, text: t, x, y, look: doc.getFont().fontStyle }); return text.call(doc, t, x, y, ...r); };
    return doc;
  } };
});
import { generateDOCX } from "@/lib/export/docx";
import { generatePDF } from "@/lib/export/pdf";
import { keptParagraphs } from "@/lib/export/entries";

/** word/document.xml out of the .docx, by its directory at the end of the file. */
function documentXml(file: Buffer): string {
  let at = file.readUInt32LE(file.lastIndexOf(Buffer.from("PK\u0005\u0006")) + 16);
  while (file.readUInt32LE(at) === 0x02014b50) {
    const [size, name, extra, comment, local] = [file.readUInt32LE(at + 20), file.readUInt16LE(at + 28), file.readUInt16LE(at + 30), file.readUInt16LE(at + 32), file.readUInt32LE(at + 42)];
    if (file.toString("utf8", at + 46, at + 46 + name) === "word/document.xml") {
      const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
      return inflateRawSync(file.subarray(start, start + size)).toString("utf8");
    }
    at += 46 + name + extra + comment;
  }
  throw new Error("no document.xml");
}
const plain = (xml: string) => xml.replace(/<w:br w:type="page"\/>/g, "\f").replace(/<w:br\/>/g, "\n").replace(/<\/w:p>/g, "\u00b6").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const PRAYER = "Lord, “hear” me.\n   I wait *here*,\n> and I don’t leave.\n\n# still mine\n---";
const ch = (n: number, title: string, theme: string | null, content: string, kept = false) =>
  ({ id: `c${n}`, project_id: "p", chapter_number: n, sort_order: n - 1, title, summary: "", key_point_ids: [], target_word_count: 1, status: "edited", kept, theme, content: { content } }) as never;
const ENTRIES = [ch(1, "First light", "Hope", PRAYER, true), ch(2, "Loose page", null, "Written *for* you.\n\nAnd again."), ch(3, "Night watch", "Rest", "Stay.", true), ch(4, "Noon", "Hope", "Thank you.", true)];
const devotional = (over = {}) => ({ book_format: "devotional", ...over }) as BookDesign;
beforeEach(() => { drawn.length = 0; });

describe("a devotional or collection on paper", () => {
  it.each([[undefined], ["numeral"], ["dropcap"], ["divider"], ["minimal"]])("Word: theme pages, titles alone, kept text as typed (opening %s)", async (chapter_opening) => {
    const text = plain(documentXml(await generateDOCX({ title: "Book", chapters: ENTRIES, design: devotional({ chapter_opening }) })));
    expect(text).not.toMatch(/Chapter|01|02/);
    const pages = text.split("\f").map((p) => p.replace(/\u00b6/g, " ").replace(/\s+/g, " ").trim());
    expect(pages.map((p) => p.slice(0, 11).trim())).toEqual(["Book", "Loose page", "Hope", "First light", "Noon", "Rest", "Night watch"].map((s) => expect.stringContaining(s.slice(0, 11))));
    expect(pages[2]).toBe("Hope");
    // Paragraph for paragraph, line for line.
    expect(text).toContain("Lord, “hear” me.\n   I wait *here*,\n> and I don’t leave.\u00b6# still mine\n---\u00b6");
    // What T.H.E.O. wrote still has its marks read.
    expect(text).toContain("Written for you.\u00b6");
  });

  it.each([[undefined], ["numeral"], ["dropcap"]])("PDF: the same pages and the same words (opening %s)", async (chapter_opening) => {
    await generatePDF({ title: "Book", chapters: ENTRIES, design: devotional({ chapter_opening }) });
    const pages = [1, 2, 3, 4, 5, 6, 7].map((n) => [...drawn.filter((d) => d.page === n).reduce((l, d) => l.set(d.y, (l.get(d.y) ?? "") + d.text), new Map<number, string>()).values()]);
    expect(pages).toEqual([["Book"], ["Loose page", "Written for you.", "And again."], ["Hope"], ["First light", ...PRAYER.replace("\n\n", "\n").split("\n")], ["Noon", "Thank you."], ["Rest"], ["Night watch", "Stay."]]);
  });

  it("a long kept line wraps without losing a word", async () => {
    const long = Array.from({ length: 900 }, (_, i) => `word${i}`).join(" ");
    await generatePDF({ title: "B", chapters: [ch(1, "T", null, long, true)], design: devotional() });
    expect(drawn.slice(2).map((d) => d.text).join(" ")).toBe(long);
  });

  it("kept text comes out of both files exactly as stored, whatever it looks like", async () => {
    const typed = ["**teach me** to wait", "*soft* and ***both***", "_under_ and __twice__", "# One", "## Two", "### Three", "> said", "---", "--- not a break", "1. first\n2. second", "- a\n- b\n* c", "two  spaces\n   an indent", "back\\slash (and) [brackets] `ticks`"];
    const stored = typed.join("\n\n");
    const book = { title: "B", chapters: [ch(1, "T", null, stored, true)], design: devotional() };
    // Word: one paragraph per blank line, nothing bold or italic, spaces marked to stay.
    const xml = documentXml(await generateDOCX(book));
    const paragraphs = plain(xml).split("\u00b6");
    const from = paragraphs.findIndex((p) => p.endsWith(typed[0]));
    expect(paragraphs.slice(from, from + typed.length).join("\n\n")).toBe(stored);
    const lines = xml.slice(xml.indexOf("**teach me**"));
    expect(lines).not.toMatch(/<w:(b|i)\/>/);
    // PDF: the bytes of the file itself, not only what was asked of the library.
    const pdf = (await generatePDF(book)).toString("latin1");
    const shown = [...pdf.matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map((m) => m[1].replace(/\\([\\()])/g, "$1"));
    expect(shown.slice(2)).toEqual(typed.flatMap((p) => p.split("\n")));
    expect(drawn.slice(2).every((d) => d.look === "normal")).toBe(true);
  });

  it("bold and italic set in the editor print alike in Word and PDF", async () => {
    const text = "**teach me** to pray, *softly*, and ***both***ered.\n\n## A *small* head\n\n> He **said** so";
    const book = { title: "B", chapters: [ch(1, "T", null, text)], design: devotional() };
    const xml = documentXml(await generateDOCX(book));
    const inWord = [...xml.matchAll(/<w:r>(.*?)<\/w:r>/g)].map(([, r]) => ({ text: plain(r), look: (/<w:b\/>/.test(r) ? "bold" : "") + (/<w:i\/>/.test(r) ? "italic" : "") || "normal" })).filter((r) => r.text.trim());
    await generatePDF(book);
    const inPdf = drawn.map(({ text, look }) => ({ text, look }));
    const said = [["teach me", "bold"], [" to pray, ", "normal"], ["softly", "italic"], [", and ", "normal"], ["both", "bolditalic"], ["ered.", "normal"], ["A ", "bold"], ["small", "bolditalic"], [" head", "bold"], ["He ", "italic"], ["said", "bolditalic"], [" so", "italic"]].map(([text, look]) => ({ text, look }));
    expect(inPdf.slice(2)).toEqual(said);
    expect(inWord.slice(-said.length)).toEqual(said);
  });

  it("a long paragraph with emphasis wraps inside the margins and loses nothing", async () => {
    const words = Array.from({ length: 700 }, (_, i) => (i % 5 === 0 ? `**word${i}**` : `word${i}`)).join(" ") + " **" + "x".repeat(300) + "**";
    await generatePDF({ title: "B", chapters: [ch(1, "T", null, words)], design: devotional() });
    const lines = new Map<string, string>();
    for (const d of drawn.slice(2)) lines.set(`${d.page}/${d.y}`, (lines.get(`${d.page}/${d.y}`) ?? "") + d.text);
    expect([...lines.values()].map((l) => l.trim()).join(" ").replace(/x x/g, "xx")).toBe(words.replace(/\*/g, ""));
    expect(new Set(drawn.map((d) => d.page)).size).toBeGreaterThan(2);
    const { default: Pdf } = await import("jspdf");
    const ruler = new Pdf({ unit: "pt", format: "letter" });
    ruler.setFontSize(12);
    for (const d of drawn.slice(2)) { ruler.setFont("helvetica", d.look); expect(d.x + ruler.getTextWidth(d.text)).toBeLessThanOrEqual(612 - 72 + 0.01); }
  });

  it("breaks and control characters pasted out of Word can't spoil the file", () => {
    expect(keptParagraphs("a\u000bb\u0007\n\n\nc\fd")).toEqual([["a", "b"], ["", "c", "d"]]);
  });
});

describe("a chapters book prints exactly as before", () => {
  const BOOK = [ch(1, "One", null, "A *b* c.\n\n> quote\n\n## Head\n\ntext"), ch(2, "Two", null, "Second.")];
  const hash = (s: string) => createHash("sha1").update(s).digest("hex");
  it("format unset and chapters give the same document, themes ignored", async () => {
    for (const chapter_opening of [undefined, "numeral", "dropcap", "divider"]) {
      const out = [];
      for (const design of [undefined, { book_format: "chapters" }]) {
        drawn.length = 0;
        const d = { ...design, chapter_opening } as BookDesign;
        const xml = documentXml(await generateDOCX({ title: "Book", chapters: BOOK, design: d }));
        await generatePDF({ title: "Book", chapters: BOOK.map((c) => ({ ...(c as object), theme: "Hope" }) as never), design: d });
        out.push(hash(xml) + hash(JSON.stringify(drawn)));
      }
      expect(out[0]).toBe(out[1]);
      if (!chapter_opening) expect(drawn.map((d) => d.text)).toContain("Chapter 1");
    }
  });
});
