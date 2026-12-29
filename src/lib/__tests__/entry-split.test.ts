import { describe, expect, it } from "vitest";
import { decodeText, joinPieces, MAX_PIECES, openingWords, readEntries, splitPiece, splitPoints, splitWriting, type Piece } from "@/lib/entry-split";

/** Every character of the source that isn't a space, a divider or a heading mark. */
const letters = (s: string) => s.replace(/\s+/g, "");
const kept = (ps: Piece[]) => letters(ps.map((p) => (p.heading ?? "") + p.content).join(""));
const titles = (ps: Piece[]) => ps.map((p) => p.title);
const POEM = "Lord, I am tired.\n  Hold the door\nuntil I find my feet.\n\nI will not run *ahead* of you.";
const many = (n: number, f: (i: number) => string, sep: string) => Array.from({ length: n }, (_, i) => f(i + 1)).join(sep);

describe("splitting finished writing", () => {
  it.each([
    ["markdown headings", many(75, (i) => `## Prayer for ${i}\n\n${POEM} (${i})`, "\n\n"), 75],
    ["numbered labels", many(120, (i) => `Day ${i}: Morning\n${POEM} (${i})`, "\n\n"), 120],
    ["numbers", many(61, (i) => `${i}. For my son\n\n${POEM} (${i})`, "\n\n"), 61],
    ["wide gaps, no headings", many(66, (i) => `${POEM} (${i})`, "\n\n\n"), 66],
    ["plain titles", many(64, (i) => `The Long Road ${i}\n\n${POEM} (${i})`, "\n\n"), 64],
    ["Amen, no headings", many(63, (i) => `Father, thank you for morning ${i}.\nIt came again.\n\nKeep us today. Amen.`, "\n\n"), 63],
  ])("%s: every piece found, every word kept, in order", (_name, text, n) => {
    const out = splitWriting(text);
    expect(out).toHaveLength(n);
    expect(kept(out)).toBe(letters(text));
    expect(out.every((p) => p.title && p.content)).toBe(true);
  });

  it("splits on dividing lines, which are not text", () => {
    const out = splitWriting(many(70, (i) => `${POEM} (${i})`, "\n\n* * *\n\n"));
    expect(out).toHaveLength(70);
    expect(out[69].content).toBe(`${POEM} (70)`);
  });

  it("leaves the text itself alone: line breaks, indents, stars and arrows", () => {
    const body = "  Lord,\nhear me.\n\n> not a quote\n*a star* and\ttab\n\n   indented";
    expect(splitWriting(`# One\n\n${body}\n\n# Two\n${body}\n`).map((p) => p.content)).toEqual([body, body]);
    expect(splitWriting(`# One\r\n${body.replace(/\n/g, "\r\n")}\r\n# Two\r\nx`)[0].content).toBe(body);
  });

  it("reads a heading over headings as the theme", () => {
    const out = splitWriting("# Grief\n\n## First night\nLord.\n\n## Second night\nStay.\n\n# Joy\n\n## Morning\nThank you.\n\n# Last word\nGo well.");
    expect(out.map((p) => [p.theme, p.title])).toEqual([["Grief", "First night"], ["Grief", "Second night"], ["Joy", "Morning"], ["", "Last word"]]);
  });

  it("keeps what comes before the first heading, and a heading with nothing under it", () => {
    const out = splitWriting("A note to begin.\n\n# One\ntext\n\n# Two");
    expect(titles(out)).toEqual(["A note to begin", "One", "Two"]);
    expect(out[2].content).toBe("");
    expect(kept(out)).toBe(letters("A note to begin.# Onetext# Two"));
  });

  it("doesn't take a greeting or a line of a poem for a title", () => {
    const out = splitWriting("Heavenly Father\n\nBe near.\n\nDear Lord\n\nBe nearer.");
    expect(out).toHaveLength(1);
    expect(out[0].heading).toBeNull();
  });

  it("text it can't divide comes in whole, for the author to split", () => {
    const out = splitWriting("One paragraph.\n\nAnother paragraph.\n\nAnd a third.");
    expect(out).toHaveLength(1);
    expect(out[0].title).toBe("One paragraph");
    expect(splitWriting("  \n ")).toEqual([]);
  });

  it("names an untitled piece by its opening words and leaves them in the text", () => {
    expect(openingWords("When the night is long and the house is finally quiet, I come.")).toBe("When the night is long and the house is finally…");
    expect(splitWriting("Short one,\nnext line")[0]).toMatchObject({ title: "Short one", content: "Short one,\nnext line" });
  });
});

describe("splitting and joining by hand", () => {
  const p: Piece = { title: "T", theme: "Hope", content: "one\nstill one\n\n\n  two\n\nthree", heading: null, gap: "\n\n" };
  it("cuts between paragraphs, and joining puts it back exactly", () => {
    const at = splitPoints(p.content);
    expect(at).toHaveLength(2);
    for (const i of at) {
      const [a, b] = splitPiece(p, i);
      expect(b.theme).toBe("Hope");
      expect(joinPieces(a, b).content).toBe(p.content);
    }
    expect(splitPiece(p, at[0]).map((x) => x.content)).toEqual(["one\nstill one", "  two\n\nthree"]);
  });
  it("cuts between lines when there is only one paragraph", () => {
    const one = { ...p, content: "a\nb\nc" };
    expect(splitPoints(one.content)).toHaveLength(2);
    const [a, b] = splitPiece(one, splitPoints(one.content)[1]);
    expect([a.content, b.content, joinPieces(a, b).content]).toEqual(["a\nb", "c", "a\nb\nc"]);
  });
  it("never cuts a heading that is too long to be a title", () => {
    const long = `# ${"word ".repeat(80).trim()}`;
    const [a, b] = splitWriting(`${long}\n\nbody\n\n# Two\n\nmore`);
    expect(a.content).toBe(`${long}\n\nbody`);
    expect(a.title.length).toBeLessThan(60);
    expect(b).toMatchObject({ title: "Two", content: "more" });
  });
  it("puts a title line back into the text when its piece is joined on", () => {
    const [a, b] = splitWriting("Day 1\nfirst\n\nDay 2\nsecond");
    expect(joinPieces(a, { ...b, title: "Renamed" }).content).toBe("first\n\nDay 2\n\nsecond");
  });
});

describe("what the server accepts", () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const row = (n: number, over = {}) => ({ id: id(n), title: " A ", theme: " Hope\n ", content: " x\ny ", ...over });
  it("takes the text untouched", () => {
    expect(readEntries({ entries: [row(1)] })).toEqual({ entries: [{ id: id(1), title: "A", theme: "Hope", content: " x\ny ", word_count: 2 }] });
  });
  it.each([
    [null], [{ entries: [] }], [{ entries: [row(1), row(1)] }], [{ entries: [row(1, { id: "x" })] }], [{ entries: [row(1, { content: " " })] }],
    [{ entries: [row(1, { title: "" })] }], [{ entries: [row(1, { theme: "x".repeat(201) })] }], [{ entries: [row(1, { content: "a\u0000" })] }],
    [{ entries: [row(1, { content: "x".repeat(1_999_999) }), row(2, { content: "xxxx" })] }],
    [{ entries: Array.from({ length: MAX_PIECES + 1 }, (_, i) => row(i)) }],
  ])("refuses the whole batch rather than trimming it (%#)", (body) => {
    expect(readEntries(body)).toHaveProperty("error");
  });
});

describe("text files", () => {
  it("reads UTF-8, Word's older .txt, and UTF-16", () => {
    expect(decodeText(new TextEncoder().encode("“Señor”"))).toBe("“Señor”");
    expect(decodeText(new Uint8Array([0x93, 0x48, 0x69, 0x94, 0x97]))).toBe("“Hi”—");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0])).replace(/^\uFEFF/, "")).toBe("Hi");
  });
});
