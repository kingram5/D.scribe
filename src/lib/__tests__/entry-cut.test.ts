import { describe, expect, it, vi } from "vitest";
import { copySpans, leftovers, readLines, recopy, sentences, spansText, unitsOf, type SourceTranscript } from "@/lib/entries/spans";
import { cutPrompt, cutTranscript, readCut } from "@/lib/entries/cut";
import { BRAINSTORM_SPEAKER_MAP } from "@/lib/speakers";

const seg = (speaker: string, text: string, i = 0) => ({ start: i, end: i + 1, text, speaker });
const talk = (...turns: [string, string][]): SourceTranscript => ({
  id: "t1",
  full_text: turns.map(([w, x]) => `${w === "Author" ? "AUTHOR" : "INTERVIEWER"}: ${x}`).join("\n\n"),
  segments: turns.map(([w, x], i) => seg(w, x, i)),
  speaker_map: BRAINSTORM_SPEAKER_MAP,
});
const reply = (...prayers: [string, number[][]][]) => JSON.stringify({ prayers: prayers.map(([title, parts]) => ({ title, parts })) });
const squash = (s: string) => s.replace(/\s+/g, "");

// Double spaces, a line break inside a prayer, curly quotes, a rambling stretch with no full stop.
const HOME = "Okay so this one's for the drive.  Lord, thank you for \u201cthe long way home.\u201d   Slow me down\nbefore I walk in the door. Amen.";
const book = talk(
  ["Interviewer", "What's the first one for?"],
  ["Author", HOME],
  ["Interviewer", "Got it, that's your prayer for the drive home. What's the next one for?"],
  ["Author", "My mom. Father, hold her hand tonight."],
  ["Interviewer", "Keep going."],
  ["Author", "And hold mine too. Amen. That's all I've got today."],
);

describe("numbering the author's sentences", () => {
  it("puts every character that isn't white space in exactly one sentence", () => {
    const rambling = Array.from({ length: 200 }, (_, i) => `word${i}${i % 13 === 0 ? "," : ""}`).join(" ");
    for (const text of [HOME, rambling, "no stop", "", " \n ", "Dr. Lee said \u201cgo.\u201d Then... we went!\n\nAmen", "a,b,c ".repeat(90)]) {
      const s = sentences(text);
      expect(squash(s.map(([a, b]) => text.slice(a, b)).join(""))).toBe(squash(text));
      s.forEach(([a, b], i) => { expect(b).toBeGreaterThan(a); if (i) expect(a).toBeGreaterThanOrEqual(s[i - 1][1]); });
    }
    expect(sentences(rambling).length).toBeGreaterThan(3);
  });

  it("shows T.H.E.O.'s lines without a number, so they can't be picked", () => {
    const p = cutPrompt(readLines(book), 0, 99);
    expect(p).toContain("T.H.E.O.: Got it, that's your prayer for the drive home.");
    expect(p).not.toMatch(/\[\d+\] (Got it|What's|Keep going)/);
    expect(p).toContain("[1] Okay so this one's for the drive.");
  });

  it("shows the line that closes the last prayer by name", () => {
    const closed = talk(["Author", "Lord, stay. Amen."], ["Interviewer", "Got it, that's your prayer for the drive home."]);
    const units = readLines(closed).filter((l) => "unit" in l).length;
    expect(cutPrompt(readLines(closed), 0, units)).toContain("your prayer for the drive home");
  });

  it("numbers another person's words for nobody, and an unlabeled recording as the author's", () => {
    const two: SourceTranscript = { id: "x", full_text: "", segments: [seg("Speaker 0", "Mine."), seg("Speaker 1", "Hers.")], speaker_map: { "Speaker 0": { role: "author" }, "Speaker 1": { role: "other", name: "Ruth" } } };
    expect(unitsOf(readLines(two)).map((u) => u.text)).toEqual(["Mine."]);
    expect(unitsOf(readLines({ ...two, speaker_map: null })).map((u) => u.text)).toEqual(["Mine.", "Hers."]);
    expect(unitsOf(readLines({ id: "y", full_text: "One. Two.", segments: [] })).map((u) => [u.seg, u.text])).toEqual([[-1, "One."], [-1, "Two."]]);
  });
});

describe("copying", () => {
  it("copies the author's words exactly, odd spacing and all", async () => {
    const [home] = await cutTranscript(book, async () => reply(["For the drive home", [[2, 5]]]));
    expect(spansText(home.spans)).toBe("Lord, thank you for \u201cthe long way home.\u201d   Slow me down\nbefore I walk in the door. Amen.");
    expect(HOME).toContain(spansText(home.spans));
    for (const s of home.spans) expect(book.segments![s.seg].text.slice(s.start, s.end)).toBe(s.text);
  });

  it("joins a prayer that runs across a T.H.E.O. line, without his words", async () => {
    // 5 = "Amen." of the first one; 6 "My mom." 7 "Father..." 8 "And hold..." 9 "Amen." 10 "That's all..."
    const n = unitsOf(readLines(book)).findIndex((u) => u.text.startsWith("Father")) + 1;
    const [mom] = await cutTranscript(book, async () => reply(["For my mom", [[n, n + 2]]]));
    expect(spansText(mom.spans)).toBe("Father, hold her hand tonight.\n\nAnd hold mine too. Amen.");
    expect(mom.spans.map((s) => s.seg)).toEqual([3, 5]);
  });

  it("does not turn a breath into a paragraph, but keeps a real break", () => {
    const t: SourceTranscript = { id: "a", full_text: "", segments: [
      { start: 0, end: 4, text: "Lord, be with", speaker: "Speaker 0" }, { start: 5, end: 8, text: "my son.", speaker: "Speaker 0" }, { start: 20, end: 22, text: "Amen.", speaker: "Speaker 0" }] };
    expect(spansText(copySpans(t, unitsOf(readLines(t)), [0, 1, 2]))).toBe("Lord, be with my son.\n\nAmen.");
  });
});

describe("what the model may answer", () => {
  it("ignores numbers that don't exist and gives a sentence to one prayer only", () => {
    expect(readCut(reply(["a", [[1, 3]]], ["b", [[3, 5]]], ["c", [[90, 99]]], ["d", [[0, 0], [-4, 1]]]), 0, 6)).toEqual([
      { title: "a", units: [0, 1, 2] }, { title: "b", units: [3, 4] }]);
    expect(readCut(reply(["back to front", [[4, 2]]], ["runs off the end", [[5, 900]]]), 0, 6).map((p) => p.units)).toEqual([[1, 2, 3], [4, 5]]);
  });
  it("survives junk inside the list, and refuses an answer that isn't one", () => {
    expect(readCut('```json\n{"prayers":[null,{"title":7,"parts":[["1",2],[1.5,2],[2],"x"]}]}\n```', 0, 5)).toEqual([{ title: "", units: [1] }]);
    expect(() => readCut('{"answer":"no"}', 0, 5)).toThrow();
    expect(() => readCut("Sorry, I can't", 0, 5)).toThrow();
  });
  it("never takes words from the answer: a prayer without a title is named by its own", async () => {
    const [p] = await cutTranscript(book, async () => JSON.stringify({ prayers: [{ parts: [[2, 5]], text: "MODEL WORDS" }] }));
    expect(p.title).toBe("Lord, thank you for \u201cthe long way...");
    expect(JSON.stringify(p)).not.toContain("MODEL");
  });
});

/** Sixty prayers in one long recording, with talk between them. */
function sixty(): SourceTranscript {
  const segments = Array.from({ length: 60 }, (_, i) => [
    seg("Author", `The next one is for person ${i}. Lord, bless person ${i} today.`, i * 3),
    seg("Interviewer", "And then?", i * 3 + 1),
    seg("Author", `Keep person ${i} safe. Amen ${i}.`, i * 3 + 2),
  ]).flat();
  return { id: "long", full_text: "", segments, speaker_map: BRAINSTORM_SPEAKER_MAP };
}
/** Answers from the numbers in the prompt, like a careful model would. */
const careful = async (prompt: string) => {
  const found: [string, number[][]][] = [];
  for (const m of prompt.matchAll(/^\[(\d+)\] (.*)$/gm)) {
    if (m[2].startsWith("Lord")) found.push([m[2], [[+m[1], +m[1]]]]);
    else if (!m[2].startsWith("The next") && found.length) found[found.length - 1][1].push([+m[1], +m[1]]);
  }
  return reply(...found);
};

describe("a book of sixty", () => {
  it("cuts the same sixty in one pass or in small windows, whatever a window's edge falls on", async () => {
    const t = sixty();
    const whole = await cutTranscript(t, careful);
    expect(whole).toHaveLength(60);
    for (const size of [30, 47, 90, 200]) {
      const ask = vi.fn(careful);
      expect(await cutTranscript(t, ask, size)).toEqual(whole);
      expect(ask.mock.calls.length).toBeGreaterThan(1);
    }
    whole.forEach((p, i) => expect(spansText(p.spans)).toBe(`Lord, bless person ${i} today.\n\nKeep person ${i} safe. Amen ${i}.`));
  });

  it("drops nothing: every sentence is in one prayer or in the leftover words", async () => {
    const t = { ...sixty(), entries_cut_at: "2026-12-29" };
    const cut = await cutTranscript(t, careful);
    const spans = cut.flatMap((p) => p.spans);
    const left = leftovers([t], spans);
    expect(left).toHaveLength(60);
    const said = t.segments!.filter((s) => s.speaker === "Author").map((s) => s.text).join("");
    const kept = [...spans, ...left.flat()].sort((a, b) => a.seg - b.seg || a.start - b.start).map((s) => s.text).join("");
    expect(squash(kept)).toBe(squash(said));
  });

  it("stops when a prayer is longer than a window, or there is no prayer at all", async () => {
    const all = async (p: string) => { const n = [...p.matchAll(/^\[(\d+)\]/gm)].map((m) => +m[1]); return reply(["all", [[n[0], n[n.length - 1]]]]); };
    expect((await cutTranscript(sixty(), all, 40)).length).toBeGreaterThan(1);
    expect(await cutTranscript(sixty(), async () => reply(), 40)).toEqual([]);
    expect(await cutTranscript({ id: "e", full_text: "", segments: [] }, async () => { throw new Error("asked"); })).toEqual([]);
  });
});

describe("leftover words", () => {
  const t = { ...book, entries_cut_at: "2026-12-29" };
  it("shows only recordings that were cut", async () => {
    expect(leftovers([book], [])).toEqual([]);
    expect(leftovers([t], []).map(spansText).join(" ")).toContain("Okay so this one's for the drive.");
  });
  it("after an edit, a prayer keeps its words and only the changed sentence comes back", async () => {
    const [home] = await cutTranscript(t, async () => reply(["Home", [[1, 5]]]));
    const edited = { ...t, segments: t.segments!.map((s, i) => (i === 1 ? { ...s, text: HOME.replace("Slow me down", "Slow me right down") } : s)) };
    const left = leftovers([edited], home.spans).map(spansText);
    expect(left[0]).toBe("Slow me right down\nbefore I walk in the door.".split("\n")[0]);
    expect(left.join(" ")).not.toContain("long way home");
    expect(spansText(home.spans)).toContain("Slow me down");
  });
  it("copies a leftover again from the transcript, never from the browser", () => {
    const block = leftovers([t], [])[0];
    expect(recopy([t], block, [])).toEqual(block);
    expect(recopy([t], block.map((s) => ({ ...s, text: "I never said this" })), [])).toBeNull();
    expect(recopy([t], block, block)).toBeNull();
    expect(recopy([t], [{ ...block[0], transcript_id: "someone else's" }], [])).toBeNull();
    expect(recopy([t], "x", [])).toBeNull();
  });
});
