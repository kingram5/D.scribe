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
  PLAIN_TRANSCRIPT, PASTOR_TRANSCRIPT, DAN_TRANSCRIPT, BRAINSTORM_LEGACY,
  PLAIN_KEY_POINTS, PASTOR_KEY_POINTS, DAN_KEY_POINTS, THEO_KEY_POINTS, BAD_PARAGRAPHS,
  PROJECT, CHAPTER, type FixtureTranscript, type FixtureKeyPoint,
} from "./helpers/theo-fixtures";
import { NO_INTERVIEW_MENTIONS_RULE, QUESTION_LINES_RULE, OTHER_SPEAKERS_RULE } from "@/lib/speakers";

const state = vi.hoisted(() => ({
  handlers: {} as Record<string, (q: unknown) => unknown>,
  writes: [] as unknown[],
  /** Every chapter-writing model call: system + user prompt. */
  calls: [] as { kind: string; system: string; user: string }[],
  /** Fast-model (claude-lite) calls, e.g. the interview guard's repair. */
  fastCalls: [] as { system: string; user: string }[],
  fastReply: null as null | ((system: string, user: string) => string),
  streamedText: "",
  forewordText: "",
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
      // The legacy foreword is written with this helper too (quality tier).
      if (system.startsWith("You are a skilled book ghostwriter. Write a compelling foreword")) {
        state.calls.push({ kind: "foreword", system, user });
        return { text: state.forewordText, usage: { input_tokens: 30, output_tokens: 60 } };
      }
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
      if (q.op === "insert") return { id: "fw1" }; // the foreword row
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

async function runForeword(text: string): Promise<{ system: string; prompt: string; saved: string | null }> {
  state.forewordText = text;
  const { POST } = await import("@/app/api/generate/route");
  const req = new Request("http://localhost/api/generate", {
    method: "POST",
    body: JSON.stringify({ type: "foreword", project_id: PROJECT.id, creative_freedom: 50, regenerate: true, chapters: [{ title: "The Drive", summary: "Leaving the farm and what it taught me." }] }),
  });
  await POST(req as never);
  const call = state.calls.find((c) => c.kind === "foreword")!;
  const insert = (state.writes as { table: string; op: string; payload: { content?: string } }[]).find((w) => w.table === "chapter_contents" && w.op === "insert");
  return { system: call.system, prompt: call.user, saved: insert?.payload.content ?? null };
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

    it(`legacy foreword: ${name}`, async () => {
      setup({ transcripts, keyPoints });
      const out = await runForeword("Welcome to the book.");
      golden(`foreword-${name}`, { system: out.system, prompt: out.prompt });
      expect(out.saved).toBe("Welcome to the book.");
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

// ── T.H.E.O. projects: the rule, the [Question] tag and the guard ────────────

const cleanEach = (_system: string, user: string) => {
  const { paragraphs } = JSON.parse(user.slice(user.indexOf("{"))) as { paragraphs: { id: string }[] };
  return JSON.stringify({ paragraphs: paragraphs.map((p) => ({ id: p.id, text: `Clean ${p.id}.` })) });
};

type Write = { table: string; op: string; payload: { content?: string; generation_params?: Record<string, unknown> } };
const contentInserts = () => (state.writes as Write[]).filter((w) => w.table === "chapter_contents" && w.op === "insert");

describe("legacy /api/generate with a T.H.E.O. brainstorm", () => {
  it("tags his questions, drops his attributions and ends the prompt with the rule", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY], keyPoints: THEO_KEY_POINTS });
    const out = await runLegacy("I remember the drive to Tulsa.");
    expect(out.prompt.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    expect(out.prompt).toContain(QUESTION_LINES_RULE);
    expect(out.prompt).toContain("[Question]: ");
    expect(out.prompt).not.toMatch(/\b(AUTHOR|INTERVIEWER):/);
    expect(out.prompt).not.toContain("This comes from T.H.E.O.");
    expect(out.prompt).not.toContain("Draws on the author and another speaker");
    expect(out.prompt).not.toContain("WHO SAID WHAT");
    expect(out.system).not.toContain(OTHER_SPEAKERS_RULE);
  });

  it("repairs mentions before the server saves; the rest of the chapter is byte-identical; no extra Ink", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY], keyPoints: THEO_KEY_POINTS });
    state.fastReply = cleanEach;
    const out = await runLegacy(`I remember the drive to Tulsa.\n\n${BAD_PARAGRAPHS[1]}\n\nThe rain kept falling, and Theology was my first love.`);
    expect(out.saved).toBe("I remember the drive to Tulsa.\n\nClean P1.\n\nThe rain kept falling, and Theology was my first love.");
    expect(state.fastCalls).toHaveLength(1);
    expect(state.fastCalls[0].user).not.toContain("drive to Tulsa");
    // Only the chapter itself is billed, at the streamed usage.
    expect(state.ink).toHaveLength(1);
    expect(state.ink[0]).toEqual(["u1", "p1", "generate", "quality", { input_tokens: 100, output_tokens: 50 }]);
    expect(out.events.some((e) => e.includes('"done":true'))).toBe(true);
  });

  it("THEO plus Pastor Mike: only Pastor Mike is credited, and [Question] is not a speaker", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY, PASTOR_TRANSCRIPT], keyPoints: [...THEO_KEY_POINTS, ...PASTOR_KEY_POINTS] });
    const out = await runLegacy("I remember.");
    const who = out.prompt.slice(out.prompt.indexOf("WHO SAID WHAT"), out.prompt.indexOf("QUESTION LINES IN THE SOURCE"));
    expect(who).toContain("Pastor Mike");
    expect(who).not.toMatch(/T\.H\.E\.O|\[Question\]|interviewer/i);
    expect(out.system).toContain(OTHER_SPEAKERS_RULE);
    expect(out.prompt).toContain("This comes from Pastor Mike, not the author.");
    expect(out.prompt).toContain("[Question] is not a speaker's name");
    expect(out.prompt.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
  });

  it("a project with no brainstorm is never scanned (saved verbatim, no repair call)", async () => {
    setup({ transcripts: [PLAIN_TRANSCRIPT], keyPoints: PLAIN_KEY_POINTS });
    const out = await runLegacy(BAD_PARAGRAPHS[1]);
    expect(out.saved).toBe(BAD_PARAGRAPHS[1]);
    expect(state.fastCalls).toHaveLength(0);
  });
});

describe("Publisher-Ready with a T.H.E.O. brainstorm", () => {
  it("draft, revise and final end with the rule; beats and editor know [Question]", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY], keyPoints: THEO_KEY_POINTS, latest: DRAFT_TEXT, craftNotes: [{ id: "n1", span: "a tapestry", problem: "cliche", fix: "plain words" }] });
    const calls = await runPublisherReady();
    const by = Object.fromEntries(calls.map((c) => [c.kind, c]));
    expect(by.beats.user).toContain(QUESTION_LINES_RULE);
    expect(by.draft.user).toContain(QUESTION_LINES_RULE);
    expect(by.draft.user.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    expect(by.edit.system).toContain("QUESTION LINES: lines tagged [Question]");
    expect(by.revise.user.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    expect(by.final.user.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    for (const c of calls) {
      expect(c.user).not.toMatch(/\b(AUTHOR|INTERVIEWER):/);
      expect(c.user).not.toContain("This comes from T.H.E.O.");
      expect(c.system).not.toContain(OTHER_SPEAKERS_RULE);
    }
  });

  it("the draft is repaired before it is saved, and the repair is never billed", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY], keyPoints: THEO_KEY_POINTS });
    state.fastReply = cleanEach;
    state.draftText = `I remember the drive.\n\n${BAD_PARAGRAPHS[0]}\n\nWe kept the pecans.`;
    const pipeline = await import("@/lib/publisher-ready/pipeline");
    await pipeline.stepDraft({ userId: "u1", runId: "run1", chapterId: CHAPTER.id });
    const [saved] = contentInserts();
    expect(saved.payload.content).toBe("I remember the drive.\n\nClean P1.\n\nWe kept the pecans.");
    expect(saved.payload.generation_params).toMatchObject({ step: "draft", interview_guard: true });
    expect((state.ink as unknown[][]).map((c) => c[2])).toEqual(["pr_draft", "pr_draft"]); // beats + draft only
  });

  it("final cleans an older chapter even when the checker finds nothing to fix", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY], keyPoints: THEO_KEY_POINTS, latest: `I remember the drive.\n\n${BAD_PARAGRAPHS[2]}` });
    state.fastReply = cleanEach;
    const pipeline = await import("@/lib/publisher-ready/pipeline");
    const res = await pipeline.stepFinal({ userId: "u1", runId: "run1", chapterId: CHAPTER.id });
    expect(state.calls.filter((c) => c.kind === "final")).toHaveLength(0); // the line editor had nothing to do
    const [saved] = contentInserts();
    expect(saved.payload.content).toBe("I remember the drive.\n\nClean P1.");
    expect(saved.payload.generation_params).toMatchObject({ step: "final", interview_guard: true });
    expect(res.version).toBe(2);
    expect(state.ink).toHaveLength(0);
  });
});

describe("Publisher-Ready interview answers (no brainstorm)", () => {
  it("revise gets the rule for its Q&A, without the [Question] rule, and the result is guarded", async () => {
    setup({
      transcripts: [PLAIN_TRANSCRIPT], keyPoints: PLAIN_KEY_POINTS, latest: DRAFT_TEXT,
      questions: [{ id: "q1", question: "What did the farm smell like?", status: "answered" }],
      answers: [{ question_id: "q1", transcript: "Like wet hay after rain." }],
    });
    state.fastReply = cleanEach;
    state.reviseText = `It smelled like wet hay.\n\n${BAD_PARAGRAPHS[1]}`;
    const pipeline = await import("@/lib/publisher-ready/pipeline");
    await pipeline.stepRevise({ userId: "u1", runId: "run1", chapterId: CHAPTER.id });
    const revise = state.calls.find((c) => c.kind === "revise")!;
    expect(revise.user).toContain("Q: What did the farm smell like?\nA: Like wet hay after rain.");
    expect(revise.user.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    expect(revise.user).not.toContain(QUESTION_LINES_RULE);
    expect(contentInserts()[0].payload.content).toBe("It smelled like wet hay.\n\nClean P1.");
  });
});

describe("legacy foreword with a T.H.E.O. brainstorm", () => {
  it("gets the rule and is repaired before it is saved; only the foreword is billed", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY], keyPoints: THEO_KEY_POINTS });
    state.fastReply = cleanEach;
    const out = await runForeword(`Welcome.\n\n${BAD_PARAGRAPHS[2]}\n\nTurn the page.`);
    expect(out.prompt.endsWith(NO_INTERVIEW_MENTIONS_RULE)).toBe(true);
    expect(out.saved).toBe("Welcome.\n\nClean P1.\n\nTurn the page.");
    expect((state.ink as unknown[][]).map((c) => c[2])).toEqual(["foreword"]);
  });
});

describe("a real human interviewer next to a T.H.E.O. brainstorm", () => {
  it("Dan stays credited, and the rule says it is only about how the book was gathered", async () => {
    setup({ transcripts: [BRAINSTORM_LEGACY, DAN_TRANSCRIPT], keyPoints: [...THEO_KEY_POINTS, ...DAN_KEY_POINTS] });
    const out = await runLegacy("I remember.");
    const who = out.prompt.slice(out.prompt.indexOf("WHO SAID WHAT"), out.prompt.indexOf("QUESTION LINES IN THE SOURCE"));
    expect(who).toContain("Dan");
    expect(who).not.toMatch(/T\.H\.E\.O/);
    expect(out.prompt).toContain("[Dan, my podcast host]: So tell me about the restaurant.");
    expect(out.prompt).toContain("This is only about how this book was gathered");
    expect(out.prompt).toContain("a host or reporter who interviewed them and is named in the source");
    // Dan's mixed point keeps its note: its transcript has no T.H.E.O. in it.
    expect(out.prompt).toContain("The restaurant started in a gas station. (Draws on the author and another speaker; keep who said what straight.)");
  });
});
