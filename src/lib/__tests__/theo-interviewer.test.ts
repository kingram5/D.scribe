/**
 * T.H.E.O. is D.Scribe's interviewer, not an "other speaker" (2026-11-28).
 * Chapters were printing "When T.H.E.O. asked me..." because brainstorm
 * transcripts labeled him role "other", which switched on the rule telling the
 * writer to credit other speakers by name.
 */

import { describe, it, expect } from "vitest";
import {
  BRAINSTORM_SPEAKER_MAP, QUESTION_TAG, QUESTION_LINES_RULE, NO_INTERVIEW_MENTIONS_RULE,
  isTheoInterviewer, effectiveLabel, hasInterviewer, hasOtherSpeakers, otherSpeakerNames,
  speakerWritingBlock, labeledText, labeledRange, authorOnlyText, voiceSourceText,
  extractionSpeakerBlock, ownerOfQuotes, keyPointSpeakerColumns, keyPointForPrompt,
  keyPointContext, interviewRuleBlock, projectSourceText,
} from "../speakers";
import { chunkTranscript } from "../chunker";
import {
  BRAINSTORM_LEGACY, BRAINSTORM_MESSAGES, PASTOR_TRANSCRIPT, DAN_TRANSCRIPT, PLAIN_TRANSCRIPT,
  LEGACY_BRAINSTORM_MAP, THEO_KEY_POINTS, PASTOR_KEY_POINTS, brainstormTranscript,
} from "./helpers/theo-fixtures";

const BRAINSTORM_NEW = brainstormTranscript("tx-theo-new", BRAINSTORM_MESSAGES, BRAINSTORM_SPEAKER_MAP);

describe("recognising T.H.E.O.", () => {
  it("new sessions store him with the interviewer role", () => {
    expect(BRAINSTORM_SPEAKER_MAP.Interviewer.role).toBe("interviewer");
    expect(isTheoInterviewer("Interviewer", BRAINSTORM_SPEAKER_MAP.Interviewer)).toBe(true);
  });

  it("an old stored brainstorm map (role other) reads as the interviewer, with no database write", () => {
    const stored = LEGACY_BRAINSTORM_MAP.Interviewer;
    expect(isTheoInterviewer("Interviewer", stored)).toBe(true);
    expect(effectiveLabel("Interviewer", stored)?.role).toBe("interviewer");
    expect(stored.role).toBe("other"); // the stored object itself is untouched
    expect(hasInterviewer(BRAINSTORM_LEGACY)).toBe(true);
  });

  it("a human interviewer in an uploaded recording stays a person (other)", () => {
    const dan = DAN_TRANSCRIPT.speaker_map!.Interviewer;
    expect(isTheoInterviewer("Interviewer", dan)).toBe(false);
    expect(effectiveLabel("Interviewer", dan)?.role).toBe("other");
    expect(hasInterviewer(DAN_TRANSCRIPT)).toBe(false);
    expect(otherSpeakerNames([DAN_TRANSCRIPT])).toEqual(["Dan"]);
  });

  it("only the exact brainstorm entry counts", () => {
    const near = { role: "other" as const, name: "T.H.E.O.", relationship: "the D.Scribe interviewer" };
    expect(isTheoInterviewer("Speaker 1", near)).toBe(false); // wrong key
    expect(isTheoInterviewer("Interviewer", { ...near, relationship: "my coach" })).toBe(false);
    expect(isTheoInterviewer("Interviewer", { ...near, name: "Theo" })).toBe(false);
    // A stray interviewer role on anyone else is read as a normal, credited person.
    expect(effectiveLabel("Speaker 1", { role: "interviewer", name: "Sarah" })).toEqual({ role: "other", name: "Sarah" });
  });
});

describe("T.H.E.O. is not an other speaker", () => {
  it("THEO only: no other speakers, no names, no writing block", () => {
    for (const t of [BRAINSTORM_LEGACY, BRAINSTORM_NEW]) {
      expect(hasOtherSpeakers(t)).toBe(false);
      expect(otherSpeakerNames([t])).toEqual([]);
      expect(speakerWritingBlock(otherSpeakerNames([t]))).toBe("");
    }
  });

  it("THEO plus Pastor Mike: only Pastor Mike is another speaker", () => {
    const txs = [BRAINSTORM_LEGACY, PASTOR_TRANSCRIPT];
    expect(txs.some(hasOtherSpeakers)).toBe(true);
    expect(otherSpeakerNames(txs)).toEqual(["Pastor Mike"]);
    const block = speakerWritingBlock(otherSpeakerNames(txs));
    expect(block).toContain("Pastor Mike");
    expect(block).not.toMatch(/T\.H\.E\.O|interviewer/i);
  });

  it("his lines are not author text or voice text", () => {
    const own = authorOnlyText(BRAINSTORM_LEGACY);
    expect(own).toContain("I want to start at the beginning");
    expect(own).not.toContain("Where do you want to begin");
    // Under 300 author words the voice baseline normally falls back to every
    // word; his questions are still never the author's voice.
    const voice = voiceSourceText(BRAINSTORM_LEGACY);
    expect(voice).toContain("I want to start at the beginning");
    expect(voice).not.toContain("Where do you want to begin");
    expect(voice).not.toMatch(/\b(AUTHOR|INTERVIEWER):/);
    // Without a brainstorm nothing changes.
    expect(voiceSourceText(DAN_TRANSCRIPT)).toBe(DAN_TRANSCRIPT.full_text);
  });
});

describe("[Question] rendering", () => {
  const expected = [
    `${QUESTION_TAG}: Where do you want to begin?`,
    "[Author]: I want to start at the beginning, with my mother and the farm in Tulsa where I grew up.",
    `${QUESTION_TAG}: That feeling of waiting for the other shoe to drop, that's actually costing you something every time you're with her.`,
    "[Author]: Yes, exactly. I never felt safe at home, and I spent years waiting for the next fight before I understood why.",
  ].join("\n\n");

  it("tags his questions [Question], exactly on the message boundaries, without the AUTHOR:/INTERVIEWER: words", () => {
    expect(labeledText(BRAINSTORM_LEGACY)).toBe(expected);
    expect(labeledText(BRAINSTORM_NEW)).toBe(expected);
  });

  it("keeps the questions visible (an answer like 'yes, exactly' needs its question)", () => {
    expect(projectSourceText([BRAINSTORM_LEGACY])).toContain("Where do you want to begin?");
  });

  it("chunks of a brainstorm carry tags and never the raw label words", () => {
    const long = brainstormTranscript("tx-long", Array.from({ length: 40 }, (_, i) => (
      i % 2 ? { role: "user" as const, content: `answer ${i} `.repeat(60) } : { role: "assistant" as const, content: `question ${i} `.repeat(15) }
    )), LEGACY_BRAINSTORM_MAP);
    for (const c of chunkTranscript(long.full_text)) {
      const text = labeledRange(long, c.startWord, c.wordCount);
      expect(text).not.toMatch(/\b(AUTHOR|INTERVIEWER):/);
      expect(text).toMatch(/^\[(Author|Question)\]: /);
      // Question tags only ever wrap question words, and Author tags answer words.
      for (const para of text.split("\n\n")) {
        if (para.startsWith(QUESTION_TAG)) expect(para).not.toContain("answer");
        if (para.startsWith("[Author]")) expect(para).not.toContain("question");
      }
    }
  });

  it("a human interviewer keeps his own name tag", () => {
    expect(labeledText(DAN_TRANSCRIPT)).toContain("[Dan, my podcast host]: So tell me about the restaurant.");
  });
});

describe("key points never come from T.H.E.O.", () => {
  it("extraction gets the question rule, not the other-speaker rule", () => {
    const block = extractionSpeakerBlock(BRAINSTORM_LEGACY);
    expect(block).toContain("QUESTIONS:");
    expect(block).not.toContain("SPEAKERS:");
    expect(extractionSpeakerBlock(DAN_TRANSCRIPT)).toContain("SPEAKERS:");
    expect(extractionSpeakerBlock(DAN_TRANSCRIPT)).not.toContain("QUESTIONS:");
    expect(extractionSpeakerBlock(PLAIN_TRANSCRIPT)).toBe("");
  });

  it("quotes from his lines own nothing, and never produce an 'interviewer' role (check constraint)", () => {
    expect(ownerOfQuotes(BRAINSTORM_LEGACY, ["That feeling of waiting for the other shoe to drop"])).toEqual({ role: null, name: null });
    expect(ownerOfQuotes(BRAINSTORM_LEGACY, ["That feeling of waiting for the other shoe to drop", "I never felt safe at home"])).toEqual({ role: "author", name: null });
    expect(keyPointSpeakerColumns(BRAINSTORM_LEGACY, ["Where do you want to begin?"])).toEqual({ speaker_role: null, speaker_name: null });
  });
});

describe("stored key points are neutralised at read time", () => {
  const [named, mixed] = THEO_KEY_POINTS;

  it("a point stored as T.H.E.O.'s gets no attribution note, with or without context", () => {
    expect(keyPointForPrompt(named).summary).toBe(named.summary);
    expect(keyPointForPrompt(named, keyPointContext([BRAINSTORM_LEGACY])).summary).toBe(named.summary);
  });

  it("a mixed point whose other voice was only T.H.E.O. gets no note (re-owned from its quotes)", () => {
    expect(keyPointForPrompt(mixed, keyPointContext([BRAINSTORM_LEGACY])).summary).toBe(mixed.summary);
  });

  it("a mixed point we can't re-own drops the note when T.H.E.O. is the project's only other voice", () => {
    const orphan = { ...mixed, transcript_id: "gone", supporting_quotes: [] };
    expect(keyPointForPrompt(orphan, keyPointContext([BRAINSTORM_LEGACY])).summary).toBe(mixed.summary);
  });

  it("a mixed point keeps its note when a real other speaker is in the project", () => {
    const orphan = { ...mixed, transcript_id: "gone", supporting_quotes: [] };
    expect(keyPointForPrompt(orphan, keyPointContext([BRAINSTORM_LEGACY, PASTOR_TRANSCRIPT])).summary)
      .toBe(`${mixed.summary} (Draws on the author and another speaker; keep who said what straight.)`);
  });

  it("real people keep their notes", () => {
    const ctx = keyPointContext([BRAINSTORM_LEGACY, PASTOR_TRANSCRIPT]);
    expect(keyPointForPrompt(PASTOR_KEY_POINTS[1], ctx).summary).toBe("Pastor Mike describes grace as unearned. (This comes from Pastor Mike, not the author.)");
  });

  it("no brainstorm in the project: exactly the old notes", () => {
    const ctx = keyPointContext([PASTOR_TRANSCRIPT]);
    expect(keyPointForPrompt(PASTOR_KEY_POINTS[1], ctx)).toEqual(keyPointForPrompt(PASTOR_KEY_POINTS[1]));
    const m = { title: "t", summary: "s.", speaker_role: "mixed" };
    expect(keyPointForPrompt(m, ctx).summary).toBe("s. (Draws on the author and another speaker; keep who said what straight.)");
    expect(keyPointForPrompt(m).summary).toBe("s. (Draws on the author and another speaker; keep who said what straight.)");
  });
});

describe("the no-interview rule", () => {
  it("names everything the book must never mention", () => {
    for (const w of ["T.H.E.O.", "interviewer", "an interview", "D.Scribe", "AI", "when asked", "someone asked me", "I was asked", "in our conversation"]) {
      expect(NO_INTERVIEW_MENTIONS_RULE).toContain(w);
    }
    expect(NO_INTERVIEW_MENTIONS_RULE).toMatch(/agreed with it in their own words/);
    expect(NO_INTERVIEW_MENTIONS_RULE).toMatch(/Never invent/);
  });

  it("is scoped to how the book was gathered, so real interviewers, a real Theo and AI as a subject stay", () => {
    expect(NO_INTERVIEW_MENTIONS_RULE).toContain("This is only about how this book was gathered");
    for (const w of ["a job interview the author went through", "a host or reporter who interviewed them", "a real person called Theo", "AI as something the author talks about"]) {
      expect(NO_INTERVIEW_MENTIONS_RULE).toContain(w);
    }
  });

  it("says [Question] is not a speaker", () => {
    expect(QUESTION_LINES_RULE).toContain(`${QUESTION_TAG} is not a speaker's name`);
  });

  it("the block ends with the rule and carries the question rule only when asked", () => {
    expect(interviewRuleBlock({ questionLines: true }).endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    expect(interviewRuleBlock({ questionLines: true })).toContain(QUESTION_LINES_RULE);
    expect(interviewRuleBlock({ questionLines: false })).not.toContain(QUESTION_LINES_RULE);
  });
});
