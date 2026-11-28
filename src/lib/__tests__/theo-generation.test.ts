/**
 * Chapter generation end to end with the database and the model stubbed:
 * the legacy /api/generate route and the Publisher-Ready steps.
 *
 * GOLDEN PROMPTS: projects with no T.H.E.O. brainstorm transcript must send
 * byte-identical prompts to what they sent before the interviewer fix. The
 * golden files were captured from the code as it stood before that change
 * (UPDATE_GOLDEN=1 rewrites them; never do that to make a diff go away).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import { fakeDb, filterValue, type FakeQuery, type TableHandler } from "./helpers/fake-db";
import {
  PLAIN_TRANSCRIPT, PASTOR_TRANSCRIPT, DAN_TRANSCRIPT,
  PLAIN_KEY_POINTS, PASTOR_KEY_POINTS, DAN_KEY_POINTS,
  PROJECT, CHAPTER, type FixtureTranscript, type FixtureKeyPoint,
} from "./helpers/theo-fixtures";

const state = vi.hoisted(() => ({
  handlers: {} as Record<string, (q: unknown) => unknown>,
  writes: [] as unknown[],
  /** Every chapter-writing model call: system + user prompt. */
  calls: [] as { kind: string; system: string; user: string }[],
  /** Fast-model (claude-lite) calls, e.g. the interview guard's repair. */
  fastCalls: [] as { system: string; user: string }[],
  fastReply: null as null | ((system: string, user: string) => string),
  streamedText: "",
  draftText: "",
  reviseText: "",
  ink: [] as unknown[],
}));

vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "u1" }, error: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/ink", () => ({
  checkInk: async () => ({ allowed: true, balance: 100, tier: "premium" }),
  recordInkUsage: async (...args: unknown[]) => { state.ink.push(args); return 1; },
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/style-memory", () => ({ loadStyleMemory: async () => null, styleMemoryPromptBlock: () => "\n\nSTYLE MEMORY BLOCK" }));
vi.mock("@/lib/voice-dials-store", () => ({ loadVoiceDialsBlock: async () => "\n\nVOICE DIALS BLOCK" }));
vi.mock("@/lib/analysis-moments-server", () => ({ loadAnalysisGuidance: async () => "\n\nAUTHOR GUIDANCE BLOCK" }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => {
    const f = fakeDbFromState();
    return f;
  },
}));
vi.mock("@/lib/claude-next", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/claude-next")>();
  return {
    ...real,
    callClaudeNext: async (system: string, user: string, opts: { jsonSchema?: { properties?: Record<string, unknown> } }) => {
      const props = opts.jsonSchema?.properties ?? {};
      const usage = { input_tokens: 10, output_tokens: 20 };
      if ("beats" in props) {
        state.calls.push({ kind: "beats", system, user });
        return { text: JSON.stringify({ beats: [{ id: "b1", what_happens: "Leaving the farm", source_quote: "we moved to Tulsa" }, { id: "b2", what_happens: "The drive", source_quote: null }] }), usage, servedBy: "claude-sonnet-5" };
      }
      if ("author_questions" in props) {
        state.calls.push({ kind: "edit", system, user });
        return { text: JSON.stringify({ author_questions: [], craft_notes: [], scores: {}, summary: "Fine." }), usage, servedBy: "claude-fable-5-1" };
      }
      if ("chapter" in props) {
        state.calls.push({ kind: "revise", system, user });
        return { text: JSON.stringify({ chapter: state.reviseText, change_log: [] }), usage, servedBy: "claude-opus-5-5" };
      }
      if ("edits" in props) {
        state.calls.push({ kind: "final", system, user });
        return { text: JSON.stringify({ edits: [] }), usage, servedBy: "claude-sonnet-5" };
      }
      state.calls.push({ kind: "draft", system, user });
      return { text: state.draftText, usage, servedBy: "claude-sonnet-5" };
    },
  };
});
vi.mock("@/lib/claude-lite", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/claude-lite")>();
  return {
    ...real,
    askClaudeWithUsage: async (system: string, user: string) => {
      state.fastCalls.push({ system, user });
      if (!state.fastReply) throw new Error("unexpected fast-model call");
      return { text: state.fastReply(system, user), usage: { input_tokens: 5, output_tokens: 7 } };
    },
  };
});

function fakeDbFromState() {
  const f = fakeDb(state.handlers as Record<string, TableHandler>);
  const origFrom = f.db.from;
  return {
    ...f.db,
    from: (t: string) => {
      const b = origFrom(t) as Record<string, (...a: unknown[]) => unknown>;
      // Mirror writes into the shared state so tests can read them.
      for (const op of ["insert", "update", "upsert", "delete"]) {
        const orig = b[op];
        b[op] = (...a: unknown[]) => { const r = orig(...a); state.writes.push({ table: t, op, payload: a[0] }); return r; };
      }
      return b;
    },
  };
}

// ── project setup ─────────────────────────────────────────────────────────────

interface Setup {
  transcripts: FixtureTranscript[];
  keyPoints: FixtureKeyPoint[];
  latest?: string | null;
  questions?: { id: string; question: string; status: string }[];
  answers?: { question_id: string; transcript: string }[];
  craftNotes?: { id: string; span: string; problem: string; fix: string }[];
}

function setup(s: Setup) {
  state.calls = [];
  state.fastCalls = [];
  state.writes = [];
  state.ink = [];
  const keyPointById = new Map(s.keyPoints.map((k) => [k.id, k]));
  const chapter = { ...CHAPTER, key_point_ids: s.keyPoints.map((k) => k.id) };
  state.handlers = {
    chapters: (q: FakeQuery) => {
      if (q.op !== "select") return null;
      if (filterValue(q, "id") === chapter.id && q.single) return chapter;
      return [];
    },
    projects: (q: FakeQuery) => (q.op === "select" ? PROJECT : null),
    transcripts: (q: FakeQuery) => (q.op === "select" ? s.transcripts : null),
    key_points: (q: FakeQuery) => {
      const ids = (filterValue(q, "id", "in") as string[]) || [];
      return ids.map((id) => keyPointById.get(id)).filter(Boolean);
    },
    enrichments: () => [],
    research_items: () => [],
    chapter_contents: (q: FakeQuery) => {
      if (q.op !== "select") return null;
      if (q.single) return s.latest ? { content: s.latest, version: 1 } : null;
      return s.latest ? [{ version: 1 }] : [];
    },
    pr_chapter_passes: (q: FakeQuery) => (q.op === "select" && q.single ? { beat_plan: [{ id: "b1", what_happens: "Leaving the farm", source_quote: "we moved to Tulsa" }] } : null),
    pr_craft_notes: (q: FakeQuery) => (q.op === "select" ? s.craftNotes ?? [] : null),
    pr_questions: (q: FakeQuery) => {
      if (q.op !== "select") return null;
      const status = filterValue(q, "status");
      const rows = s.questions ?? [];
      return status ? rows.filter((r) => r.status === status) : rows;
    },
    pr_answers: (q: FakeQuery) => (q.op === "select" ? s.answers ?? [] : null),
  } as unknown as Record<string, (q: unknown) => unknown>;
}

// ── legacy /api/generate driver ──────────────────────────────────────────────

const originalFetch = globalThis.fetch;

async function runLegacy(streamed: string): Promise<{ system: string; prompt: string; saved: string | null; events: string[] }> {
  let sent: { system: string; messages: { content: string }[] } | null = null;
  globalThis.fetch = vi.fn(async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    sent = body;
    const lines = [
      { type: "message_start", message: { usage: { input_tokens: 100 } } },
      ...streamed.match(/[\s\S]{1,40}/g)!.map((text) => ({ type: "content_block_delta", delta: { type: "text_delta", text } })),
      { type: "message_delta", usage: { output_tokens: 50 } },
    ].map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
    return new Response(lines, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }) as unknown as typeof fetch;
  try {
    const { POST } = await import("@/app/api/generate/route");
    const req = new Request("http://localhost/api/generate", { method: "POST", body: JSON.stringify({ chapter_id: CHAPTER.id, creative_freedom: 50 }) });
    const res = await POST(req as never);
    const events = (await (res as Response).text()).split("\n\n").filter(Boolean);
    const insert = (state.writes as { table: string; op: string; payload: { content?: string } }[]).find((w) => w.table === "chapter_contents" && w.op === "insert");
    return { system: sent!.system, prompt: sent!.messages[0].content, saved: insert?.payload.content ?? null, events };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// ── Publisher-Ready driver ───────────────────────────────────────────────────

const DRAFT_TEXT = "I remember the drive to Tulsa.\n\nThe rain was a tapestry on the windshield, and I wanted to delve into why it mattered.";

async function runPublisherReady() {
  const pipeline = await import("@/lib/publisher-ready/pipeline");
  const base = { userId: "u1", runId: "run1", chapterId: CHAPTER.id };
  state.draftText = DRAFT_TEXT;
  state.reviseText = DRAFT_TEXT;
  await pipeline.stepDraft({ ...base, creativeFreedom: 50 });
  await pipeline.stepEdit(base);
  await pipeline.stepRevise(base);
  await pipeline.stepFinal(base);
  return state.calls.map((c) => ({ ...c }));
}

// ── golden files ─────────────────────────────────────────────────────────────

const GOLDEN_DIR = path.join(__dirname, "__fixtures__", "prompt-golden");

function golden(name: string, value: unknown) {
  const file = path.join(GOLDEN_DIR, `${name}.json`);
  if (process.env.UPDATE_GOLDEN === "1" || !fs.existsSync(file)) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
    return;
  }
  // Parsed, so checkout line endings can't fail the comparison.
  expect(value).toEqual(JSON.parse(fs.readFileSync(file, "utf8")));
}

const SCENARIOS: [string, FixtureTranscript[], FixtureKeyPoint[]][] = [
  ["unlabeled", [PLAIN_TRANSCRIPT], PLAIN_KEY_POINTS],
  ["pastor-mike", [PASTOR_TRANSCRIPT], PASTOR_KEY_POINTS],
  ["human-interviewer-dan", [DAN_TRANSCRIPT], DAN_KEY_POINTS],
];

beforeEach(() => { state.fastReply = null; });

describe("golden prompts: projects with no T.H.E.O. transcript are unchanged", () => {
  for (const [name, transcripts, keyPoints] of SCENARIOS) {
    it(`legacy /api/generate: ${name}`, async () => {
      setup({ transcripts, keyPoints });
      const out = await runLegacy("I remember the drive to Tulsa.\n\nThe rain kept falling.");
      golden(`legacy-${name}`, { system: out.system, prompt: out.prompt });
      expect(out.saved).toBe("I remember the drive to Tulsa.\n\nThe rain kept falling.");
      expect(state.fastCalls).toHaveLength(0);
    });

    it(`publisher-ready draft/edit/revise/final: ${name}`, async () => {
      setup({ transcripts, keyPoints, latest: DRAFT_TEXT, craftNotes: [{ id: "n1", span: "a tapestry", problem: "cliche", fix: "plain words" }] });
      const calls = await runPublisherReady();
      expect(calls.map((c) => c.kind)).toEqual(["beats", "draft", "edit", "revise", "final"]);
      golden(`pr-${name}`, calls);
      expect(state.fastCalls).toHaveLength(0);
    });
  }
});
