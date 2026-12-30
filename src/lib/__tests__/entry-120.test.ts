// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { cutSystem, cutTranscript, CUT_SYSTEM, CUT_WRITTEN_SYSTEM, type CutEntry } from "@/lib/entries/cut";
import { compareAll, findRepeats, type Comparable } from "@/lib/entries/repeats";
import { isWritten, leftovers, readLines, spansText, unitsOf, type SourceTranscript } from "@/lib/entries/spans";
import { readDocument } from "@/lib/documents/read";
import { documentSegments, joinSegments } from "@/lib/documents/text";
import { DOCUMENT_SPEAKER_MAP } from "@/lib/speakers";
import { carefulCut, flat, IN_BOTH, recording, said, typed, wordFile } from "./helpers/prayers-120";

// Kyle 2026-12-29: a recording and a Word document with 120 prayers between them,
// on a book set at 50. The document goes through the same reader the Upload step uses.
let tape: SourceTranscript;
let doc: SourceTranscript;
let fromTape: CutEntry[];
let fromDoc: CutEntry[];
const count = (s: string) => s.split(/\s+/).filter(Boolean).length;

beforeAll(async () => {
  const segments = recording().map((s) => ({ ...s, speaker: "Speaker 0" }));
  tape = { id: "tape", full_text: segments.map((s) => s.text).join(" "), segments };
  const { text } = await readDocument(new File([await wordFile()], "prayers.docx"), "docx");
  const paragraphs = documentSegments(text);
  doc = { id: "doc", full_text: joinSegments(paragraphs), segments: paragraphs, speaker_map: DOCUMENT_SPEAKER_MAP };
  fromTape = await cutTranscript(tape, async (p) => carefulCut(p));
  fromDoc = await cutTranscript(doc, async (p) => carefulCut(p));
});
const entries = (): Comparable[] => [...fromTape, ...fromDoc].map((e, i) => ({ id: String(i + 1), words: spansText(e.spans) }));

describe("120 prayers from a recording and a Word document", () => {
  it("finds all 120, word for word, in the order said and typed", () => {
    expect(fromTape.map((e) => flat(spansText(e.spans)))).toEqual(said.map((p) => p.words));
    expect(fromDoc.map((e) => flat(spansText(e.spans)))).toEqual(typed.map((p) => p.words));
    expect(fromTape.length + fromDoc.length).toBe(120);
  });

  it("a typed heading is the title and nowhere else, however it was typed", () => {
    typed.forEach((p, i) => {
      if (p.heading) expect(fromDoc[i].title).toBe(p.heading);
      expect(fromDoc[i].spans.some((s) => s.head)).toBe(!!p.heading);
      if (p.heading) expect(spansText(fromDoc[i].spans).startsWith(p.heading)).toBe(false);
    });
  });

  it("nothing is lost: every word is in a prayer, a title or the leftovers, and only talk is left over", () => {
    for (const [t, cut] of [[tape, fromTape], [doc, fromDoc]] as const) {
      const spans = cut.flatMap((e) => e.spans);
      const left = leftovers([{ ...t, entries_cut_at: "2026-12-29" }], spans);
      expect(spans.reduce((n, s) => n + count(s.text), 0) + left.flat().reduce((n, s) => n + count(s.text), 0)).toBe(count(t.segments!.map((s) => s.text).join(" ")));
    }
    const left = leftovers([{ ...doc, entries_cut_at: "x" }], fromDoc.flatMap((e) => e.spans)).map(spansText);
    expect(left.join("|")).toBe("Prayers for Ordinary Days\n\nPart One: Neighbors and Health|Part Two: Seasons and Home|To do: ask Ruth about the cover");
  });

  it("cuts the same in small windows, wherever their edges fall", async () => {
    for (const size of [120, 333]) {
      expect(await cutTranscript(doc, async (p) => carefulCut(p), size)).toEqual(fromDoc);
      // Read again from its first sentence, a spoken prayer loses the "next one is for" before it: same words, plainer title.
      expect((await cutTranscript(tape, async (p) => carefulCut(p), size)).map((e) => e.spans)).toEqual(fromTape.map((e) => e.spans));
    }
  });

  it("points at the six said and typed, and at no others", () => {
    const pairs = findRepeats(entries()).map((r) => [Number(r.first), Number(r.second)]);
    // On the tape prayer n is entry n; in the document it is entry 66 + (n - 60).
    expect(pairs).toEqual(IN_BOTH.map((n) => [n, n + 6]));
  });

  it("with room to spare on both sides of the line", () => {
    const all = compareAll(entries(), 0.05).sort((a, b) => b.score - a.score);
    const real = all.filter((p) => p.repeat).map((p) => p.score);
    const other = all.filter((p) => !p.repeat).map((p) => p.score);
    console.log(`lowest real repeat ${Math.min(...real).toFixed(2)}, closest two different prayers ${Math.max(...other).toFixed(2)}`);
    expect(Math.min(...real)).toBeGreaterThan(0.85);
    expect(Math.max(...other)).toBeLessThan(0.5);
  });

  it("the model is told which kind it reads, and sees the document's paragraphs", async () => {
    expect([isWritten(tape), isWritten(doc)]).toEqual([false, true]);
    expect([cutSystem(tape), cutSystem(doc)]).toEqual([CUT_SYSTEM, CUT_WRITTEN_SYSTEM]);
    let prompt = "";
    await cutTranscript(doc, async (p) => { prompt = p; return carefulCut(p); });
    expect(prompt).toMatch(/^<document>\n\[1\] Prayers for Ordinary Days\n\n\[2\] Part One/);
    await cutTranscript(tape, async (p) => { prompt = p; return carefulCut(p); });
    expect(prompt).not.toContain("\n\n");
    expect(unitsOf(readLines(doc)).length).toBeGreaterThan(200);
  });
});
