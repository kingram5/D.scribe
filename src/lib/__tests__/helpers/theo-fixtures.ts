/**
 * Shared source material for the T.H.E.O. self-reference tests: one project
 * shape per speaker situation. The brainstorm transcript is built exactly the
 * way /api/brainstorm/summarize builds it (full_text carries AUTHOR: /
 * INTERVIEWER: prefixes, segments carry the bare messages).
 */

import type { SpeakerMap } from "@/lib/speakers";
import type { TranscriptSegment } from "@/types";

export interface FixtureTranscript {
  id: string;
  full_text: string;
  segments: TranscriptSegment[] | null;
  speaker_map: SpeakerMap | null;
}

/** Same construction as src/app/api/brainstorm/summarize/route.ts. */
export function brainstormTranscript(id: string, messages: { role: "user" | "assistant"; content: string }[], speakerMap: SpeakerMap): FixtureTranscript {
  return {
    id,
    full_text: messages.map((m) => `${m.role === "user" ? "AUTHOR" : "INTERVIEWER"}: ${m.content}`).join("\n\n"),
    segments: messages.map((m, i) => ({ start: i, end: i + 1, text: m.content, speaker: m.role === "user" ? "Author" : "Interviewer" })),
    speaker_map: speakerMap,
  };
}

/** The exact map stored on brainstorm transcripts before the interviewer role existed (and by migration 031). */
export const LEGACY_BRAINSTORM_MAP: SpeakerMap = {
  Author: { role: "author" },
  Interviewer: { role: "other", name: "T.H.E.O.", relationship: "the D.Scribe interviewer" },
};

export const BRAINSTORM_MESSAGES: { role: "user" | "assistant"; content: string }[] = [
  { role: "assistant", content: "Where do you want to begin?" },
  { role: "user", content: "I want to start at the beginning, with my mother and the farm in Tulsa where I grew up." },
  { role: "assistant", content: "That feeling of waiting for the other shoe to drop, that's actually costing you something every time you're with her." },
  { role: "user", content: "Yes, exactly. I never felt safe at home, and I spent years waiting for the next fight before I understood why." },
];

export const PLAIN_TRANSCRIPT: FixtureTranscript = {
  id: "tx-plain",
  full_text: "My father lost the farm and we moved to Tulsa. I remember the drive and the smell of rain on the highway. Years later I bought land of my own and planted pecans.",
  segments: null,
  speaker_map: null,
};

export const PASTOR_TRANSCRIPT: FixtureTranscript = {
  id: "tx-pastor",
  full_text: "I remember my own first job at the diner. Grace is a gift you cannot earn, and the prodigal son came home to a feast.",
  segments: [
    { start: 0, end: 4, text: "I remember my own first job at the diner.", speaker: "Speaker 0" },
    { start: 4, end: 9, text: "Grace is a gift you cannot earn, and the prodigal son came home to a feast.", speaker: "Speaker 1" },
  ],
  speaker_map: { "Speaker 0": { role: "author" }, "Speaker 1": { role: "other", name: "Pastor Mike", relationship: "my pastor" } },
};

/** A real human interviewer in an uploaded recording. Must stay a person ("other"). */
export const DAN_TRANSCRIPT: FixtureTranscript = {
  id: "tx-dan",
  full_text: "So tell me about the restaurant. We opened it in a gas station with two fryers and a borrowed sign.",
  segments: [
    { start: 0, end: 2, text: "So tell me about the restaurant.", speaker: "Interviewer" },
    { start: 2, end: 6, text: "We opened it in a gas station with two fryers and a borrowed sign.", speaker: "Author" },
  ],
  speaker_map: { Interviewer: { role: "other", name: "Dan", relationship: "my podcast host" }, Author: { role: "author" } },
};

export const BRAINSTORM_LEGACY = brainstormTranscript("tx-theo", BRAINSTORM_MESSAGES, LEGACY_BRAINSTORM_MAP);

export interface FixtureKeyPoint {
  id: string;
  transcript_id: string;
  title: string;
  summary: string;
  supporting_quotes: string[];
  speaker_role?: string | null;
  speaker_name?: string | null;
}

export const PLAIN_KEY_POINTS: FixtureKeyPoint[] = [
  { id: "kp-1", transcript_id: "tx-plain", title: "Losing the farm", summary: "The family loses the farm and moves to Tulsa.", supporting_quotes: ["My father lost the farm and we moved to Tulsa"] },
];

export const PASTOR_KEY_POINTS: FixtureKeyPoint[] = [
  { id: "kp-2", transcript_id: "tx-pastor", title: "First job", summary: "The diner job.", supporting_quotes: ["my own first job at the diner"], speaker_role: "author", speaker_name: null },
  { id: "kp-3", transcript_id: "tx-pastor", title: "Grace", summary: "Pastor Mike describes grace as unearned.", supporting_quotes: ["Grace is a gift you cannot earn"], speaker_role: "other", speaker_name: "Pastor Mike" },
];

export const DAN_KEY_POINTS: FixtureKeyPoint[] = [
  { id: "kp-4", transcript_id: "tx-dan", title: "The gas station", summary: "The restaurant started in a gas station.", supporting_quotes: ["We opened it in a gas station with two fryers"], speaker_role: "mixed", speaker_name: null },
];

export const THEO_KEY_POINTS: FixtureKeyPoint[] = [
  { id: "kp-5", transcript_id: "tx-theo", title: "Waiting for the other shoe", summary: "T.H.E.O. observes that waiting for the other shoe to drop costs the author something.", supporting_quotes: ["That feeling of waiting for the other shoe to drop"], speaker_role: "other", speaker_name: "T.H.E.O." },
  { id: "kp-6", transcript_id: "tx-theo", title: "Never safe at home", summary: "The author never felt safe at home.", supporting_quotes: ["That feeling of waiting for the other shoe to drop", "I never felt safe at home"], speaker_role: "mixed", speaker_name: null },
];

export const PROJECT = {
  id: "p1",
  user_id: "u1",
  title: "Rain on the Highway",
  audience: "General",
  scripture_translation: null,
  voice_profile: { tone: "warm and plain", formality_score: 2 },
  narrative_tracker: null,
};

export const CHAPTER = {
  id: "ch1",
  project_id: "p1",
  chapter_number: 1,
  title: "The Drive",
  summary: "Leaving the farm and what it taught me.",
  target_word_count: 1500,
  status: "outlined",
};

/** Real production output (anonymised). */
export const BAD_PARAGRAPHS = [
  'When I was talking all of this through with T.H.E.O., the interviewer who helped me get this book out of my head and onto the page, T.H.E.O. said something that stopped me: "That feeling of waiting for the other shoe to drop, that\'s actually costing you something every time you\'re with her."',
  "When T.H.E.O. asked me where I wanted to begin, I didn't hesitate. I said I wanted to start at the beginning.",
  "I said something close to that when T.H.E.O. and I sat down to start pulling this book out of me.",
];
