import { describe, it, expect, vi, beforeEach } from "vitest";

const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: log }));
// The guard must never touch Ink: fail loudly if anything imports it.
vi.mock("@/lib/ink", () => { throw new Error("interview-guard must not import Ink"); });

import {
  findInterviewMentions, repairInterviewMentions, guardInterviewMentions, mentionOptionsFor,
  sourceMentionsTheo, splitParagraphs, type FastAsk,
} from "../interview-guard";
import { BRAINSTORM_SPEAKER_MAP } from "../speakers";
import { BAD_PARAGRAPHS, BRAINSTORM_LEGACY, PLAIN_TRANSCRIPT, brainstormTranscript, type FixtureTranscript } from "./helpers/theo-fixtures";

const STRICT = { flagTitleCaseTheo: true };
const LOOSE = { flagTitleCaseTheo: false };

/** Stub fast model: answers each paragraph id with the given rewrite. */
function stub(rewrite: (id: string, text: string) => string): FastAsk & { calls: { system: string; user: string }[] } {
  const calls: { system: string; user: string }[] = [];
  const fn = (async (system: string, user: string) => {
    calls.push({ system, user });
    const { paragraphs } = JSON.parse(user.slice(user.indexOf("{"))) as { paragraphs: { id: string; text: string }[] };
    return { text: JSON.stringify({ paragraphs: paragraphs.map((p) => ({ id: p.id, text: rewrite(p.id, p.text) })) }), usage: { input_tokens: 100, output_tokens: 40 } };
  }) as unknown as FastAsk & { calls: typeof calls };
  fn.calls = calls;
  return fn;
}

beforeEach(() => { log.info.mockClear(); log.warn.mockClear(); log.error.mockClear(); });

describe("findInterviewMentions", () => {
  it("flags every real production fixture", () => {
    for (const p of BAD_PARAGRAPHS) {
      expect(findInterviewMentions(p, LOOSE)).toHaveLength(1);
      expect(findInterviewMentions(p, STRICT)).toHaveLength(1);
    }
    expect(findInterviewMentions(BAD_PARAGRAPHS[0], LOOSE)[0].matches).toEqual(expect.arrayContaining(["T.H.E.O.", "the interviewer"]));
  });

  it("always flags T.H.E.O. in any form, THEO, D.Scribe and the/my interviewer", () => {
    for (const s of ["t.h.e.o. said", "T. H. E. O. said", "T.H.E.O said", "THEO said", "my interviewer said", "The interviewer said", "I used D.Scribe", "I used D.scribe", "I used Dscribe"]) {
      expect(findInterviewMentions(s, LOOSE)).toHaveLength(1);
    }
  });

  it("never flags theology, theory, Theodore, THEOLOGY or describe", () => {
    const text = "Theology was my first love.\n\nMy theory was simple.\n\nTheodore came by.\n\nTHEOLOGY 101 was hard.\n\nLet me describe it.";
    expect(findInterviewMentions(text, STRICT)).toEqual([]);
  });

  it("flags title-case Theo only when told to", () => {
    expect(findInterviewMentions("When Theo asked me where to begin, I knew.", STRICT)).toHaveLength(1);
    expect(findInterviewMentions("When Theo asked me where to begin, I knew.", LOOSE)).toEqual([]);
  });

  it("leaves a real Theo alone: a source that names one turns title-case flagging off", () => {
    const son: FixtureTranscript = { ...PLAIN_TRANSCRIPT, full_text: "My son Theo was born in March, the week the river flooded." };
    const opts = mentionOptionsFor([son]);
    expect(opts.flagTitleCaseTheo).toBe(false);
    expect(findInterviewMentions("My son Theo was born in March.", opts)).toEqual([]);
    // No Theo anywhere in the source: flag him.
    expect(mentionOptionsFor([PLAIN_TRANSCRIPT]).flagTitleCaseTheo).toBe(true);
  });

  it("an author talking TO T.H.E.O. in a brainstorm doesn't count as a real Theo", () => {
    const chat = brainstormTranscript("tx", [
      { role: "assistant", content: "Where do you want to begin?" },
      { role: "user", content: "Hey Theo, good question. Thanks, Theo." },
    ], BRAINSTORM_SPEAKER_MAP);
    expect(sourceMentionsTheo([chat])).toBe(false);
    const son = brainstormTranscript("tx", [
      { role: "assistant", content: "Who matters most?" },
      { role: "user", content: "My son Theo, without a doubt." },
    ], BRAINSTORM_SPEAKER_MAP);
    expect(sourceMentionsTheo([son])).toBe(true);
  });

  it("his own questions never count as a real Theo, and interview answers do", () => {
    const asks = brainstormTranscript("tx", [{ role: "assistant", content: "I'm Theo. Where do you want to begin?" }, { role: "user", content: "At the farm." }], BRAINSTORM_SPEAKER_MAP);
    expect(sourceMentionsTheo([asks])).toBe(false);
    expect(sourceMentionsTheo([BRAINSTORM_LEGACY], ["My grandson Theo plays the drums."])).toBe(true);
  });

  it("a real Theo named between commas still counts (brainstorm line and interview answer)", () => {
    const son = brainstormTranscript("tx", [
      { role: "assistant", content: "Who matters most?" },
      { role: "user", content: "My son, Theo, was born in March." },
    ], BRAINSTORM_SPEAKER_MAP);
    expect(sourceMentionsTheo([son])).toBe(true);
    expect(sourceMentionsTheo([BRAINSTORM_LEGACY], ["I love my grandson, Theo."])).toBe(true);
    expect(mentionOptionsFor([son]).flagTitleCaseTheo).toBe(false);
  });
});

describe("repairInterviewMentions", () => {
  const CLEAN = "I remember the drive to Tulsa.";
  const chapter = [CLEAN, BAD_PARAGRAPHS[1], "  The rain didn't stop for three days.  ", BAD_PARAGRAPHS[2], "We kept the pecans."].join("\n\n\n");

  it("rewrites only flagged paragraphs; everything else is byte-identical", async () => {
    const ask = stub((id) => `Fixed ${id}.`);
    const r = await repairInterviewMentions(chapter, { ...STRICT, ask });
    expect(ask.calls).toHaveLength(1);
    expect(r.text).toBe([CLEAN, "Fixed P1.", "  The rain didn't stop for three days.  ", "Fixed P2.", "We kept the pecans."].join("\n\n\n"));
    const before = splitParagraphs(chapter);
    const after = splitParagraphs(r.text);
    for (const i of [0, 1, 3, 4, 5, 7, 8]) expect(after[i]).toBe(before[i]);
    expect(r).toMatchObject({ flagged: 2, remaining: 0, attempts: 1 });
    // Only the flagged paragraphs are sent to the model.
    expect(ask.calls[0].user).not.toContain("pecans");
    expect(ask.calls[0].system).toContain("NO INTERVIEW ON THE PAGE");
  });

  it("retries once when a mention survives, then stops", async () => {
    let n = 0;
    const ask = stub(() => (n++ === 0 ? "T.H.E.O. still here." : "Clean now."));
    const r = await repairInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, ask });
    expect(ask.calls).toHaveLength(2);
    expect(r).toMatchObject({ text: "Clean now.", remaining: 0, attempts: 2 });
  });

  it("keeps the repaired text and reports what is left after one retry", async () => {
    const ask = stub(() => "When T.H.E.O. asked me, I answered.");
    const r = await repairInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, ask });
    expect(ask.calls).toHaveLength(2);
    expect(r.remaining).toBe(1);
    expect(r.text).toBe("When T.H.E.O. asked me, I answered.");
  });

  it("removes a paragraph the model empties, with one separator", async () => {
    const ask = stub(() => "");
    const r = await repairInterviewMentions(`${CLEAN}\n\n${BAD_PARAGRAPHS[2]}\n\nWe kept the pecans.`, { ...STRICT, ask });
    expect(r.text).toBe(`${CLEAN}\n\nWe kept the pecans.`);
  });

  it("an unreadable reply counts as an attempt and the retry runs", async () => {
    let n = 0;
    const ask = (async () => ({ text: n++ === 0 ? "not json" : JSON.stringify({ paragraphs: [{ id: "P1", text: "Clean." }] }), usage: { input_tokens: 1, output_tokens: 1 } })) as FastAsk;
    const r = await repairInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, ask });
    expect(r).toMatchObject({ text: "Clean.", attempts: 2, remaining: 0 });
  });

  it("a chapter with single line breaks still sends only the flagged line", async () => {
    const ask = stub(() => "I knew where to begin.");
    const text = `## The Drive\nI remember the drive.\n${BAD_PARAGRAPHS[1]}\nWe kept the pecans.`;
    const r = await repairInterviewMentions(text, { ...STRICT, ask });
    expect(r.text).toBe("## The Drive\nI remember the drive.\nI knew where to begin.\nWe kept the pecans.");
    expect(ask.calls[0].user).not.toContain("pecans");
  });

  it("never sends an oversized unit (left over and reported instead)", async () => {
    const big = `When T.H.E.O. asked me, ${"word ".repeat(1000)}`;
    const ask = stub(() => "x");
    const r = await repairInterviewMentions(big, { ...STRICT, ask });
    expect(ask.calls).toHaveLength(0);
    expect(r).toMatchObject({ text: big, remaining: 1, attempts: 0 });
  });
});

describe("guardInterviewMentions", () => {
  const where = { route: "/test", userId: "u1", chapterId: "ch1" };

  it("does nothing (no model call) on a clean chapter", async () => {
    const ask = stub(() => "x");
    expect(await guardInterviewMentions("Theology was my first love.", { ...STRICT, log: where, ask })).toBe("Theology was my first love.");
    expect(ask.calls).toHaveLength(0);
  });

  it("logs usage and cost, never bills", async () => {
    const ask = stub(() => "Clean.");
    expect(await guardInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, log: where, ask })).toBe("Clean.");
    expect(log.info).toHaveBeenCalledTimes(1);
    const meta = log.info.mock.calls[0][1].meta;
    expect(meta).toMatchObject({ billed: false, flagged: 1, remaining: 0, usage: { input_tokens: 100, output_tokens: 40 } });
    expect(meta.usd).toBeCloseTo((100 * 1 + 40 * 5) / 1e6, 8);
  });

  it("warns and saves the repaired text when a mention survives the retry", async () => {
    const ask = stub(() => "When T.H.E.O. asked me, I answered.");
    expect(await guardInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, log: where, ask })).toBe("When T.H.E.O. asked me, I answered.");
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it("keeps the original text when the model call fails", async () => {
    const ask = (async () => { throw new Error("overloaded"); }) as FastAsk;
    expect(await guardInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, log: where, ask })).toBe(BAD_PARAGRAPHS[1]);
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("keeps the original text when the repair hangs past the time limit", async () => {
    const ask = (() => new Promise(() => {})) as unknown as FastAsk;
    expect(await guardInterviewMentions(BAD_PARAGRAPHS[1], { ...STRICT, log: where, ask, timeoutMs: 20 })).toBe(BAD_PARAGRAPHS[1]);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(String(log.error.mock.calls[0][1].error)).toContain("timed out");
  });

  it("never returns an empty chapter", async () => {
    const ask = stub(() => "");
    expect(await guardInterviewMentions(BAD_PARAGRAPHS[2], { ...STRICT, log: where, ask })).toBe(BAD_PARAGRAPHS[2]);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });
});
