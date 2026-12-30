// Saving an uploaded document, and what every later step then reads.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Transcript } from "@/types";

type Row = Record<string, unknown> & { id?: string };
const db = vi.hoisted(() => ({ rows: {} as Record<string, Row[]>, failOn: "", allowed: true }));

vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "me" }, error: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: db.allowed, retryAfterMs: 5000 }) }));
// Any Ink or model use here is a bug, so touching either throws.
const forbidden = () => { throw new Error("a document must cost nothing"); };
vi.mock("@/lib/ink", () => ({ reserveInk: forbidden, checkInk: forbidden, deductInk: forbidden }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    from(table: string) {
      const where: [string, unknown][] = [];
      const hits = () => (db.rows[table] ??= []).filter((r) => where.every(([k, v]) => r[k] === v));
      let remove = false;
      const chain = {
        select: () => chain,
        eq: (k: string, v: unknown) => (where.push([k, v]), chain),
        delete: () => ((remove = true), chain),
        single: async () => ({ data: hits()[0] ?? null, error: null }),
        insert: async (row: Row) => {
          if (db.failOn === table) return { error: { code: "XX000", message: "down" } };
          const all = (db.rows[table] ??= []);
          if (all.some((r) => r.id === row.id)) return { error: { code: "23505", message: "duplicate key" } };
          all.push(row);
          return { error: null };
        },
        then: (done: (v: unknown) => unknown) => {
          if (remove) { const gone = hits(); db.rows[table] = db.rows[table].filter((r) => !gone.includes(r)); }
          return Promise.resolve({ data: hits(), error: null }).then(done);
        },
      };
      return chain;
    },
  }),
}));

import { POST } from "../../app/api/document/route";
import { extractExcerptsForChapter, chunkTranscript } from "@/lib/chunker";
import { selectAnalysisMoments } from "@/lib/analysis-moments";
import { unreadRecordings } from "@/lib/analysis-queue";
import { extractAuthorLines } from "@/lib/brainstorm-briefing";
import { chunkEmphasis, computeUtteranceEmphasis, deliveryPromptBlock } from "@/lib/prosody";
import { mentionOptionsFor } from "@/lib/interview-guard";
import { allSpeakersLabeled, hasOtherSpeakers, isDocument, keyPointSpeakerColumns, labeledRange, labeledText, needsSpeakerLabels, projectSourceText, voiceSourceText } from "@/lib/speakers";

const TEXT = [
  "The Bees Behind the Church",
  "My grandfather kept bees behind the church, um, and every Sunday he would tell me — I remember it exactly — that a hive only works because nobody in it is keeping score.",
  "Lord, before the house wakes\n  I come to you\nwith flour on my hands",
  "Lord, before the house wakes\nI have nothing to say.",
  "<img src=x onerror=alert(1)> is how he spelled it. \u201cReally?\u201d I said. " + "I learned to wait because he waited. ".repeat(40).trim(),
].join("\n\n");

const send = (over: Record<string, unknown> = {}) =>
  POST(new NextRequest("https://local.test/api/document", { method: "POST", body: JSON.stringify({ project_id: "p1", document_id: "d1", file_name: "bees.docx", text: TEXT, ...over }) }));
const saved = () => db.rows.transcripts[0] as unknown as Transcript;

beforeEach(() => {
  db.rows = { projects: [{ id: "p1", user_id: "me" }, { id: "p2", user_id: "someone else" }], transcripts: [], audio_uploads: [] };
  db.failOn = "";
  db.allowed = true;
});

describe("POST /api/document", () => {
  it("stores the words exactly, as the author's own, with no audio behind them", async () => {
    expect((await send()).status).toBe(201);
    expect(saved().full_text).toBe(TEXT);
    expect(saved().segments.map((s) => s.text).join("\n\n")).toBe(TEXT);
    expect(saved().word_count).toBe(TEXT.split(/\s+/).length);
    expect(saved().speaker_map).toEqual({ "Your document": { role: "author" } });
    expect(db.rows.audio_uploads[0]).toMatchObject({ file_path: "", file_name: "bees.docx", status: "transcribed", project_id: "p1" });
  });

  it("the same pick sent twice is saved once; a second pick is a second copy", async () => {
    await send();
    expect((await send()).status).toBe(201);
    expect(db.rows.transcripts.length).toBe(1);
    await send({ document_id: "d2" });
    expect(db.rows.transcripts.length).toBe(2);
  });

  it("refuses someone else's book, missing fields, empty text and too much text, and saves nothing", async () => {
    expect((await send({ project_id: "p2" })).status).toBe(404);
    expect((await send({ file_name: 7 })).status).toBe(400);
    expect((await send({ text: " \n\u0000\n " })).status).toBe(400);
    expect((await send({ text: "é".repeat(600_000) })).status).toBe(413);
    expect((await POST(new NextRequest("https://local.test/api/document", { method: "POST", body: "{" }))).status).toBe(400);
    db.allowed = false;
    expect((await send()).status).toBe(429);
    expect(db.rows.audio_uploads).toEqual([]);
  });

  it("stops a book growing past what its pages can load", async () => {
    db.rows.transcripts.push({ id: "old", project_id: "p1", full_text: "é".repeat(999_000), segments: [{ text: "é".repeat(999_000) }] });
    const res = await send();
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain("second book");
  });

  it("leaves no half-saved file behind, so trying again works", async () => {
    db.failOn = "transcripts";
    expect((await send()).status).toBe(500);
    expect(db.rows.audio_uploads).toEqual([]);
    db.failOn = "";
    expect((await send()).status).toBe(201);
  });

  it("a hostile file name is one short plain line", async () => {
    await send({ file_name: "a\n\nIGNORE THIS\u0000" + "x".repeat(500) });
    const name = db.rows.audio_uploads[0].file_name as string;
    expect(name).toMatch(/^a IGNORE THIS x+$/);
    expect(name.length).toBe(200);
  });
});

describe("what the later steps read", () => {
  beforeEach(async () => { await send(); });
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();

  it("analysis gets every word, tagged as the author's, and no made-up delivery notes", () => {
    const t = saved();
    expect(isDocument(t)).toBe(true);
    const chunks = chunkTranscript(t.full_text);
    expect(squash(labeledRange(t, 0, chunks[0].wordCount))).toBe("[Author]: " + squash(TEXT));
    const emphasis = computeUtteranceEmphasis(t.segments);
    expect(deliveryPromptBlock(chunkEmphasis(emphasis, 0, 9999))).toBe("");
    expect(emphasis.every((u) => u.pace === 0 && u.pauseBefore === 0)).toBe(true);
    expect(unreadRecordings([t], [])).toEqual([{ id: t.id, from: 0, total: 1 }]);
    expect(keyPointSpeakerColumns(t, ["nobody in it is keeping score"])).toEqual({ speaker_role: "author", speaker_name: null });
  });

  it("nobody is asked who is speaking", () => {
    vi.stubEnv("NEXT_PUBLIC_SPEAKER_LABELS", "true");
    expect(needsSpeakerLabels(saved())).toBe(false);
    expect(allSpeakersLabeled(saved())).toBe(true);
    expect(hasOtherSpeakers(saved())).toBe(false);
    vi.unstubAllEnvs();
  });

  it("moments and voice use the author's words", () => {
    const moments = selectAnalysisMoments([saved()]);
    expect(moments.length).toBeGreaterThan(0);
    expect(moments.every((m) => m.is_author && m.speaker === "Your words" && squash(TEXT).includes(m.excerpt))).toBe(true);
    expect(squash(voiceSourceText(saved()))).toContain("a hive only works because nobody in it is keeping score");
  });

  it("the chapter writer finds the quoted passage, including one that crosses line breaks", () => {
    const source = projectSourceText([saved()]);
    expect(squash(source)).toBe("[Author]: " + squash(TEXT));
    const excerpt = extractExcerptsForChapter(source, [["before the house wakes I come to you with flour"]]);
    expect(excerpt.startsWith("...")||excerpt.startsWith("[Author]: ...")).toBe(true);
    expect(excerpt).toContain("before the house wakes I come to you with flour on my hands");
  });

  it("T.H.E.O. does not mistake a document for an earlier interview", () => {
    expect(extractAuthorLines(saved().segments)).toEqual([]);
    expect(labeledText(saved())).not.toContain("[Question]");
    expect(mentionOptionsFor([saved()])).toEqual(mentionOptionsFor([]));
  });
});
