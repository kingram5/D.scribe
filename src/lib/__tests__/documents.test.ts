// Word, PDF and text files become a transcript word for word (Kyle 2026-12-29).
// @vitest-environment node
import fs from "fs";
import path from "path";
import JSZip from "jszip";
import { jsPDF } from "jspdf";
import { Document, FootnoteReferenceRun, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { describe, expect, it } from "vitest";
import { MAX_PART_BYTES } from "@/lib/documents/docx";
import { problemMessage, skippedMessage, type DocumentProblem } from "@/lib/documents/errors";
import { linesToText } from "@/lib/documents/pdf";
import { fileKind, readDocument } from "@/lib/documents/read";
import { byteLength, countWords, DOCUMENT_LIMITS, documentSegments, joinSegments, tidyDocumentText } from "@/lib/documents/text";

const file = (bytes: BlobPart, name: string, type = "") => new File([bytes], name, { type });
const words = (s: string) => s.split(/\s+/).filter(Boolean);
const problem = async (p: Promise<unknown>) => p.then(() => "read it", (e) => e.problem ?? String(e));
const fixture = (n: string) => fs.readFileSync(path.join(__dirname, "__fixtures__/documents", n));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
async function rawDocx(body: string, doctype = "") {
  const zip = new JSZip();
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8"?>${doctype}<w:document ${W}><w:body>${body}</w:body></w:document>`);
  return file(await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" }), "raw.docx");
}

const LONG = "I kept the letter in my coat for eleven years, um, and I — well — I never told a soul “what it said” until Tuesday & even then <b>only</b> half.";

describe("Word files", () => {
  it("every word, in order, exactly as typed", async () => {
    const doc = new Document({
      footnotes: { 1: { children: [new Paragraph("She was 94 at the time.")] } },
      sections: [{ children: [
        new Paragraph({ text: "Chapter One", heading: HeadingLevel.HEADING_1 }),
        new Paragraph({ children: [new TextRun("I kept the "), new TextRun({ text: "letter", bold: true }), new TextRun(" "), new TextRun({ text: "in", italics: true }), new TextRun(LONG.slice("I kept the letter in".length)), new FootnoteReferenceRun(1)] }),
        new Paragraph("Lord, before the house wakes"),
        new Paragraph("I come to you"),
        new Paragraph(""),
        new Paragraph({ children: [new TextRun("Teach me to wait"), new TextRun({ text: "the way bread waits.", break: 1 })] }),
        new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph("Bees")] }), new TableCell({ children: [new Paragraph("Forty hives")] })] })] }),
        new Paragraph("Café, naïve, 日本, שלום, 🐝"),
      ] }],
    });
    const { text } = await readDocument(file(new Uint8Array(await Packer.toBuffer(doc)), "book.docx"), "docx");
    expect(text).toBe(["Chapter One", LONG, "Lord, before the house wakes\nI come to you", "Teach me to wait\nthe way bread waits.\nBees\nForty hives\nCafé, naïve, 日本, שלום, 🐝", "She was 94 at the time."].join("\n\n"));
  });

  it("track changes: what was added stays, what was removed is gone; settings and field codes are not words", async () => {
    const { text } = await readDocument(await rawDocx(
      `<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">Keep </w:t></w:r><w:ins><w:r><w:t>this</w:t></w:r></w:ins><w:del><w:r><w:delText>not that</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:t>too</w:t><w:tab/><w:t>1</w:t><w:noBreakHyphen/><w:t>2</w:t></w:r><w:r><w:instrText>PAGEREF x</w:instrText></w:r></w:p>`
      + `<w:p><mc:AlternateContent><mc:Choice><w:txbxContent><w:p><w:r><w:t>In a box</w:t></w:r></w:p></w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent><w:p><w:r><w:t>In a box</w:t></w:r></w:p></w:txbxContent></mc:Fallback></mc:AlternateContent></w:p>`), "docx");
    expect(text).toBe("Keep this too\t1-2\n\nIn a box");
  });

  it("markup typed as text stays text", async () => {
    const { text } = await readDocument(await rawDocx(`<w:p><w:r><w:t>&lt;script&gt;alert(1)&lt;/script&gt; &amp;amp;</w:t></w:r></w:p>`), "docx");
    expect(text).toBe("<script>alert(1)</script> &amp;");
  });

  it("refuses hostile and broken files", async () => {
    const bomb = await rawDocx(`<w:p><w:r><w:t>${"a".repeat(MAX_PART_BYTES + 1000)}</w:t></w:r></w:p>`);
    expect(bomb.size).toBeLessThan(200_000);
    expect(await problem(readDocument(bomb, "docx"))).toBe("too_big");
    // Home-made entities (the "billion laughs" trick) are never expanded.
    expect(await problem(readDocument(await rawDocx(`<w:p><w:r><w:t>&b;</w:t></w:r></w:p>`, `<!DOCTYPE x [<!ENTITY a "ha"><!ENTITY b "&a;&a;">]>`), "docx"))).toBe("damaged");
    expect(await problem(readDocument(await rawDocx("<w:sdt>".repeat(60_000)), "docx"))).toBe("damaged");
    expect(await problem(readDocument(file("PK\u0003\u0004 nope", "x.docx"), "docx"))).toBe("damaged");
    expect(await problem(readDocument(await rawDocx("<w:p/>"), "docx"))).toBe("empty");
    const zip = new JSZip(); zip.file("xl/workbook.xml", "<x/>");
    expect(await problem(readDocument(file(await zip.generateAsync({ type: "arraybuffer" }), "sheet.docx"), "docx"))).toBe("damaged");
  });

  it("tells a locked .docx from an old .doc renamed", async () => {
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(600).fill(0)];
    const locked = [...ole, ...[..."EncryptedPackage"].flatMap((c) => [c.charCodeAt(0), 0])];
    expect(await problem(readDocument(file(new Uint8Array(ole), "a.docx"), "docx"))).toBe("old_word");
    expect(await problem(readDocument(file(new Uint8Array(locked), "a.docx"), "docx"))).toBe("password");
  });
});

describe("PDF files", () => {
  for (const name of ["book-spaced", "book-indented", "poems"]) {
    it(`${name}: a PDF printed by a browser keeps every word and every paragraph`, async () => {
      const want = fixture(`${name}.txt`).toString("utf8").replace(/\r\n/g, "\n");
      const { text, skippedPages } = await readDocument(file(new Uint8Array(fixture(`${name}.pdf`)), "b.pdf"), "pdf");
      expect(skippedPages).toEqual([]);
      expect(words(text)).toEqual(words(want));
      expect(text).toBe(want);
    }, 30_000);
  }

  it("says so when it is locked, damaged, blank or a scan", async () => {
    const locked = new jsPDF({ encryption: { userPassword: "bees", ownerPassword: "hive", userPermissions: [] } });
    locked.text("secret", 20, 20);
    expect(await problem(readDocument(file(locked.output("arraybuffer"), "l.pdf"), "pdf"))).toBe("password");
    expect(await problem(readDocument(file("%PDF-1.7 this is not one", "d.pdf"), "pdf"))).toBe("damaged");
    expect(await problem(readDocument(file(new jsPDF().output("arraybuffer"), "e.pdf"), "pdf"))).toBe("empty");
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const scan = new jsPDF();
    scan.addImage(png, "PNG", 10, 10, 180, 250);
    // Nothing typed: every page waits to be read as a picture, and nothing is spent yet.
    const all = await readDocument(file(scan.output("arraybuffer"), "s.pdf"), "pdf");
    expect(all).toEqual({ text: "", skippedPages: [], scan: { id: expect.stringMatching(/^[0-9a-f]{64}$/), pages: [1], parts: [] } });
    // Part typed, part picture: the typed page is free text, the other waits.
    scan.addPage();
    scan.text("The typed half.", 20, 20);
    expect(await readDocument(file(scan.output("arraybuffer"), "s.pdf"), "pdf"))
      .toMatchObject({ text: "The typed half.", skippedPages: [], textPictures: undefined, scan: { id: expect.any(String), pages: [1], parts: [{ page: 2, text: "The typed half." }] } });
    // Past the limit: a pure scan is turned away, a typed book keeps its words and says what was left out.
    const long = new jsPDF();
    for (let i = 0; i < 52; i++) { long.addImage(png, "PNG", 10, 10, 180, 250); long.addPage(); }
    expect(await problem(readDocument(file(long.output("arraybuffer"), "l.pdf"), "pdf"))).toBe("scan_too_long");
    long.text("The end.", 20, 20);
    const over = await readDocument(file(long.output("arraybuffer"), "l.pdf"), "pdf");
    expect([over.text, over.scan?.pages.length, over.skippedPages, over.scan?.parts]).toEqual(["The end.", 50, [51, 52], [{ page: 53, text: "The end." }]]);
    expect(skippedMessage([51], "s.pdf")).toBe("Page 51 of “s.pdf” is a picture past the 50 we read from one file, so any words on it were left out.");
  }, 30_000);

  it("a scan that already carries text is never taken as typed in silence", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    doc.text("Page one is typed.", 72, 72);
    doc.addImage(png, "PNG", 400, 600, 100, 80); // a small picture is only a picture
    doc.addPage();
    doc.addImage(png, "PNG", 0, 0, 612, 792);
    doc.text("a scanner app guess", 72, 72, { renderingMode: "invisible" });
    doc.addPage();
    for (let i = 0; i < 4; i++) doc.addImage(png, "PNG", 40, 40 + i * 170, 530, 170); // cut into strips
    doc.text("Scanned with an app", 72, 780);
    doc.addPage();
    doc.text("Page four is typed.", 72, 72);
    const r = await readDocument(file(doc.output("arraybuffer"), "s.pdf"), "pdf");
    expect(r.scan).toBeUndefined();
    expect(r.text).toContain("a scanner app guess"); // the default: its text, free
    expect(r.textPictures).toEqual({
      pages: [2, 3], uncheckedFrom: undefined,
      scan: { id: expect.stringMatching(/^[0-9a-f]{64}$/), pages: [2, 3], parts: [{ page: 1, text: "Page one is typed." }, { page: 4, text: "Page four is typed." }] },
    });
  }, 30_000);

  it("a page written in strokes, with no picture and no letters, is a page to read", async () => {
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    for (let i = 0; i < 60; i++) doc.line(72 + i * 5, 100, 74 + i * 5, 112);
    expect((await readDocument(file(doc.output("arraybuffer"), "s.pdf"), "pdf")).scan?.pages).toEqual([1]);
    const ruled = new jsPDF({ unit: "pt", format: "letter" });
    for (let i = 0; i < 25; i++) ruled.line(72, 100 + i * 24, 540, 100 + i * 24);
    expect(await problem(readDocument(file(ruled.output("arraybuffer"), "r.pdf"), "pdf"))).toBe("empty");
  }, 30_000);

  it("a word split over two lines: joined only when the book also prints it whole", () => {
    const at = (text: string, i: number, right = 500) => ({ text, x: 72, right, y: 700 - i * 14, size: 10 });
    const lines = [at("We spoke of baptism and then of bap-", 0), at("tism again, under a well-", 1), at("known oak that stood by the river there", 2), at("for years.", 3, 110)];
    expect(linesToText([{ width: 612, lines }])).toBe("We spoke of baptism and then of baptism again, under a well-known oak that stood by the river there for years.");
  });

  const at = (text: string, i: number, right = 500, size = 10) => ({ text, x: 72, right, y: 700 - i * 14, size });
  const join = (...t: string[]) => linesToText([{ width: 612, lines: [...t, "and the river ran on past the old mill house"].map((x, i) => at(x, i)) }]).replace(" and the river ran on past the old mill house", "");
  it("a line break never adds or takes a space inside the author's words", () => {
    expect(join("I did not believe him —", "not at first")).toBe("I did not believe him — not at first");
    expect(join("I did not believe him—", "not at first")).toBe("I did not believe him—not at first");
    expect(join("I did not believe him", "— not at first")).toBe("I did not believe him — not at first");
    expect(join("My aunt Mary-", "Ann kept bees")).toBe("My aunt Mary-Ann kept bees");
    expect(join("the quiet pre-", "1987 years")).toBe("the quiet pre-1987 years");
    expect(join("both first-", "and second-hand")).toBe("both first- and second-hand");
    expect(join("we were bap\u00AD", "tized there")).toBe("we were baptized there");
    expect(join("\u6211\u7684\u7956\u7236", "\u990A\u871C\u8702")).toBe("\u6211\u7684\u7956\u7236\u990A\u871C\u8702");
  });

  it("titles and greetings that open every page stay; page numbers and small running heads go", () => {
    const page = (n: number, top: string, topSize: number) => ({ width: 612, lines: [at(top, 0, 200, topSize), at(`Entry ${"abcdef"[n]} begins with the bread and the morning light`, 2), at("and goes on to the end of the page as it should", 3), { ...at(String(n + 1), 45, 300), x: 296 }] });
    const text = (top: (n: number) => string, size: number) => linesToText([0, 1, 2, 3, 4, 5].map((n) => page(n, top(n), size)));
    const days = text((n) => `Day ${n + 1}`, 10);
    for (let n = 1; n <= 6; n++) expect(days).toContain(`Day ${n}\n`);
    expect(days).not.toMatch(/^\d+$/m);
    expect(text(() => "Dear Sarah,", 10).match(/Dear Sarah,/g)?.length).toBe(6);
    expect(text(() => "What the Hive Knew", 8)).not.toContain("Hive");
  });

  it("two columns read down one side, then the other", () => {
    const col = (n: string, x: number) => Array.from({ length: 6 }, (_, i) => ({ text: `${n}${i} some words here`, x, right: x + 200, y: 700 - i * 14, size: 10 }));
    expect(linesToText([{ width: 612, lines: [...col("a", 72), ...col("b", 330)] }])).toBe([..."012345"].map((i) => `a${i} some words here`).concat([..."012345"].map((i) => `b${i} some words here`)).join(" "));
  });

  it("a 600-page book is put together in seconds, not minutes", () => {
    const lines = Array.from({ length: 40 }, (_, i) => at("the bread and the river and the long road home that we walked in the dark of that wint", i));
    const start = performance.now();
    const text = linesToText(Array.from({ length: 600 }, () => ({ width: 612, lines })));
    expect(text).toBe(Array(600 * 40).fill(lines[0].text).join(" ")); // nothing lost or doubled where text is set aside
    expect(performance.now() - start).toBeLessThan(15_000); // was several minutes
  }, 60_000);
});

describe("text files", () => {
  const read = async (b: BlobPart) => (await readDocument(file(b, "n.txt"), "text")).text;
  it("reads what Notepad, TextEdit and old Windows save", async () => {
    const t = "Café “one”\n  indented — um, yes\n\nTwo";
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...t].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    expect(await read(t.replace(/\n/g, "\r\n"))).toBe(t);
    expect(await read("\uFEFF" + t)).toBe(t);
    expect(await read(utf16)).toBe(t);
    expect(await read(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe("Café");
  });
  it("Markdown is kept as typed", async () => {
    expect(await read("# Title\n\n> > *star* >> two")).toBe("# Title\n\n> > *star* >> two");
  });
  it("one long paragraph per line becomes one paragraph each", async () => {
    const p = "word ".repeat(60).trim();
    expect(documentSegments(await read(`${p}\n${p}`)).length).toBe(2);
  });
  it("refuses an empty file, a renamed program and one that is too long", async () => {
    expect(await problem(read(""))).toBe("empty");
    expect(await problem(read(" \n\n "))).toBe("empty");
    expect(await problem(read("MZ\u0000\u0000"))).toBe("damaged");
    expect(await problem(read("word ".repeat(DOCUMENT_LIMITS.maxTextBytes / 5 + 10)))).toBe("too_long");
    expect(await problem(readDocument({ size: DOCUMENT_LIMITS.maxFileBytes + 1 } as File, "text"))).toBe("too_big");
  });
});

describe("what the card does with each file", () => {
  const kind = (name: string, type = "") => fileKind({ name, type });
  it("recordings go the way they always did, even with no type", () => {
    for (const [n, t] of [["a.mp3", "audio/mpeg"], ["a.M4A", ""], ["v.mp4", "video/mp4"], ["memo", ""], ["memo", "audio/mp4"], ["a.webm", "video/webm"], ["x", "application/octet-stream"]]) expect(kind(n, t)).toEqual({ audio: true });
    // Dropped files were always filtered; one with no name or type clue is not sent as audio.
    expect(fileKind({ name: "a folder", type: "" }, true)).toEqual({ problem: "unsupported" });
    expect(fileKind({ name: "a.mp3", type: "audio/mpeg" }, true)).toEqual({ audio: true });
  });
  it("writing is read, everything else gets a plain answer", () => {
    expect(kind("a.DOCX")).toEqual({ document: "docx" });
    expect(kind("a.pdf", "application/octet-stream")).toEqual({ document: "pdf" });
    expect(kind("notes.md")).toEqual({ document: "text" });
    expect(kind("notes", "text/plain")).toEqual({ document: "text" });
    expect(kind("a.doc", "application/msword")).toEqual({ problem: "old_word" });
    for (const n of ["a.jpg", "a.JPEG", "a.PNG", "a.webp", "a.heic", "a.HEIF"]) expect(kind(n)).toEqual({ photo: true });
    expect(kind("image", "image/jpeg")).toEqual({ photo: true });
    for (const n of ["a.gif", "a.tiff", "a.svg"]) expect(kind(n)).toEqual({ problem: "picture" });
    for (const n of ["a.rtf", "a.pages", "a.html", "a.zip"]) expect(kind(n)).toEqual({ problem: "unsupported" });
  });
  it("messages name the file and use no em dash", () => {
    for (const p of ["old_word", "password", "empty", "damaged", "too_big", "too_long", "scan_too_long", "unreadable", "picture", "heic", "bad_picture", "photo_too_big", "not_checked", "unsupported"] as DocumentProblem[]) {
      const m = problemMessage(p, "My notes.pdf");
      expect(m).toContain("“My notes.pdf”");
      expect(m).not.toContain("—");
    }
  });
});

describe("size", () => {
  it("a book at the limit still fits through the site's 4.5 MB door, twice over as the page sends it", () => {
    for (const para of ["Short one, “said” so.\n\n", "Žluťoučký kůň úpěl ďábelské ódy. ".repeat(12) + "\n\n"]) {
      const text = tidyDocumentText(para.repeat(Math.floor(DOCUMENT_LIMITS.maxTextBytes / byteLength(para))));
      const segments = documentSegments(text);
      const body = byteLength(JSON.stringify({ transcript_id: "x".repeat(36), segments, full_text: joinSegments(segments), word_count: countWords(text) }));
      console.log("PATCH body at the limit:", (body / 1e6).toFixed(2), "MB");
      expect(body).toBeLessThan(4_500_000);
    }
  });
  it("tidying is stable, so the server stores exactly what the browser read", () => {
    const t = tidyDocumentText("\uFEFF\n a\u0000 b \r\n\r\n\r\n\r\nc\u2028d \f e\uD83D");
    expect(t).toBe(" a b\n\nc\nd\n\n e\uFFFD");
    expect(tidyDocumentText(t)).toBe(t);
  });
});
