import { createHash } from "crypto";
import { inflateRawSync } from "zlib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookDesign } from "@/lib/book-design";

const drawn = vi.hoisted(() => [] as { page: number; text: string; y: number }[]);
vi.mock("jspdf", async (orig) => {
  const real = await orig<{ default: new (o: object) => Record<string, unknown> }>();
  return { default: function (o: object) {
    const doc = new real.default(o) as unknown as { text: (t: string | string[], x: number, y: number, ...r: unknown[]) => unknown; getCurrentPageInfo: () => { pageNumber: number } };
    const text = doc.text;
    doc.text = function (t, x, y, ...r) { drawn.push({ page: doc.getCurrentPageInfo().pageNumber, text: String(t), y }); return text.call(doc, t, x, y, ...r); };
    return doc;
  } };
});
import { generateDOCX } from "@/lib/export/docx";
import { generatePDF } from "@/lib/export/pdf";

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
const ch = (n: number, title: string, theme: string | null, content: string, how?: string, status = "generated") =>
  ({ id: `c${n}`, chapter_number: n, sort_order: n, title, status, theme, content: { content, generation_params: how ? { entry: { how, source: null } } : null } }) as never;
const BOOK = [ch(0, "Foreword", null, "Welcome."), ch(1, "First light", "Hope", PRAYER, "as_is"), ch(2, "Night watch", "Rest", "Written *for* you.", "written"), ch(3, "Noon", "Hope", "Thank **you**.", "as_is", "edited")];
const design = (over = {}) => ({ book_format: "collection", ...over }) as BookDesign;
beforeEach(() => { drawn.length = 0; });

describe("a book of prayers on paper", () => {
  it.each([[undefined], ["numeral"], ["dropcap"], ["divider"]])("Word: contents by theme, theme pages, titles alone, kept text as said (opening %s)", async (chapter_opening) => {
    const text = plain(documentXml(await generateDOCX({ title: "Book", chapters: BOOK, design: design({ chapter_opening }) })));
    expect(text).not.toMatch(/Chapter|01|02/);
    const pages = text.split("\f").map((p) => p.replace(/\u00b6/g, " ").replace(/\s+/g, " ").trim());
    expect(pages.slice(0, 2)).toEqual(["Book", "Contents Hope First light Noon Rest Night watch"]);
    expect(pages.map((p) => p.split(" ")[0])).toEqual(["Book", "Contents", "Foreword", "Hope", "First", "Noon", "Rest", "Night"]);
    expect(pages[3]).toBe("Hope");
    expect(text).toContain("Lord, “hear” me.\n   I wait *here*,\n> and I don’t leave.\u00b6# still mine\n---\u00b6");
    // T.H.E.O.'s text and the author's own edits still have their marks read.
    expect(text).toContain("Written for you.\u00b6");
    expect(text).toContain("Thank you.\u00b6");
  });
  it("PDF: the same pages and the same words", async () => {
    await generatePDF({ title: "Book", chapters: BOOK, design: design() });
    const pages = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => drawn.filter((d) => d.page === n).map((d) => d.text));
    expect(pages).toEqual([["Book"], ["Contents", "Hope", "First light", "Noon", "Rest", "Night watch"], ["Foreword", "Welcome."], ["Hope"], ["First light", ...PRAYER.replace("\n\n", "\n").split("\n")], ["Noon", "Thank you."], ["Rest"], ["Night watch", "Written for you."]]);
  });
});

it("a chapters book prints exactly as before: no contents page, no theme pages, themes ignored", async () => {
  const chapters = [ch(1, "One", null, "A *b* c.\n\n> quote\n\n## Head\n\ntext"), ch(2, "Two", null, "Second.")];
  const hash = (s: string) => createHash("sha1").update(s).digest("hex");
  for (const chapter_opening of [undefined, "numeral", "dropcap", "divider"]) {
    const out: string[] = [];
    for (const over of [{}, { book_format: "chapters" }]) {
      drawn.length = 0;
      const d = { ...over, chapter_opening } as BookDesign;
      const xml = documentXml(await generateDOCX({ title: "Book", chapters, design: d }));
      await generatePDF({ title: "Book", chapters: chapters.map((c) => ({ ...(c as object), theme: "Hope" }) as never), design: d });
      out.push(hash(xml) + hash(JSON.stringify(drawn)));
    }
    expect(out[0]).toBe(out[1]);
    expect(drawn.map((d) => d.text)).not.toContain("Contents");
    if (!chapter_opening) expect(drawn.map((d) => d.text)).toContain("Chapter 1");
  }
});
