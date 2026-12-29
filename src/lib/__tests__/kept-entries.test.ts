import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { readFileSync, readdirSync } from "fs";
import path from "path";
import { fakeDb, filterValue, type FakeDb, type FakeQuery } from "./helpers/fake-db";

/** Writing the author brought in finished (chapters.kept) comes out of every bulk action unchanged. */

const m = vi.hoisted(() => ({ db: null as unknown as FakeDb, rpc: vi.fn(), checkInk: vi.fn(), charge: vi.fn(), model: vi.fn(), balance: vi.fn(), claim: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "user" }, error: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/ink", async (orig) => ({ ...(await orig<object>()), checkInk: m.checkInk, recordInkUsage: m.charge, ensureBalance: m.balance }));
vi.mock("@/lib/free-chapter", () => ({ claimFreeStep: m.claim, finishFreeStep: vi.fn(), alreadyRunning: vi.fn() }));
vi.mock("@/lib/claude-lite", async (orig) => ({ ...(await orig<object>()), askClaudeWithUsage: m.model }));
vi.mock("@/app/api/publisher-ready/_shared", async (orig) => ({ ...(await orig<object>()), guard: async () => ({ user: { id: "user" }, error: null }) }));
vi.mock("@/lib/supabase", () => ({ createServerClient: () => ({ ...m.db.db, rpc: m.rpc }) }));

import { POST as generate } from "@/app/api/generate/route";
import { POST as enrich } from "@/app/api/enrich/route";
import { POST as rewriteChapter } from "@/app/api/rewrite/chapter/route";
import { POST as rewriteSelection } from "@/app/api/rewrite/selection/route";
import { POST as coherence } from "@/app/api/coherence/route";
import { POST as outline } from "@/app/api/outline/route";
import { GET as readRun, POST as startRun } from "@/app/api/publisher-ready/run/route";
import { POST as runStep } from "@/app/api/publisher-ready/step/route";
import { POST as interview } from "@/app/api/publisher-ready/interview/route";
import { POST as interviewRoom } from "@/app/api/publisher-ready/interview/room/route";
import { POST as expandOutline } from "@/app/api/outline/expand/route";
import { PATCH as saveText } from "@/app/api/chapter-content/[chapterId]/route";
import { POST as restoreText } from "@/app/api/chapter-content/[chapterId]/restore/route";
import { ENTRY_WRITING_MESSAGE } from "@/lib/entry-writing-message";
import { POST as createProject } from "@/app/api/project/route";
import { PATCH as patchProject } from "@/app/api/project/[id]/route";
import { GET as readTexts, PATCH as renameTheme, POST as addEntries } from "@/app/api/project/[id]/entries/route";
import { stepDraft, stepEdit, stepFinal, stepRevise } from "@/lib/publisher-ready/pipeline";
import { editorFinished } from "@/lib/publisher-ready/interview";
import { readApproval, readSortReply } from "@/lib/point-sorting";

const LONG = "This closing paragraph is easily long enough to count as one for the pass.";
const chapter = (id: string, n: number, over = {}) => ({ id, project_id: "p", chapter_number: n, sort_order: n - 1, title: id, summary: "", key_point_ids: [], target_word_count: 900, status: "edited", kept: false, ...over });
const BOOK = () => [chapter("a", 1), chapter("prayer", 2, { kept: true }), chapter("b", 3), chapter("c", 4)];
let chapters: ReturnType<typeof chapter>[];
let project: Record<string, unknown>;
let passes: { chapter_id: string }[];

beforeEach(() => {
  chapters = BOOK();
  project = { id: "p", user_id: "user", title: "Book", audience: "General", voice_profile: null };
  passes = [];
  const pick = (q: FakeQuery) => {
    let rows = chapters.filter((c) => q.filters.every(([k, f, v]) => k !== "eq" || (c as Record<string, unknown>)[f] === v));
    if (q.cols.includes("projects(")) rows = rows.map((c) => ({ ...c, projects: project }));
    return q.single ? rows[0] ?? null : rows;
  };
  m.db = fakeDb({
    chapters: pick,
    projects: () => project,
    pr_runs: (q) => (q.op === "insert" ? { id: "run" } : filterValue(q, "id") ? { id: "run", project_id: "p", status: "drafting" } : null),
    pr_chapter_passes: () => passes,
    key_points: () => [{ id: "k", title: "t", summary: "s" }],
    chapter_contents: (q) => (q.op === "select" ? { id: "v", content: `${LONG}\n\nMiddle.\n\n${LONG}`, version: 1 } : null),
  });
  for (const f of [m.checkInk, m.charge, m.model, m.balance, m.claim, m.rpc]) f.mockReset();
  m.checkInk.mockResolvedValue({ allowed: true, balance: 500, tier: "premium" });
  m.balance.mockResolvedValue({ ink_balance: 5000, topup_ink: 0 });
  m.claim.mockResolvedValue("no");
  m.charge.mockResolvedValue(0);
  m.rpc.mockResolvedValue({ data: 1, error: null });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no model may be called"); }));
});

const req = (body: object) => new NextRequest("https://local.test/x", { method: "POST", body: JSON.stringify(body) });
const at = { params: Promise.resolve({ id: "p" }) };
const written = () => m.db.writes.filter((w) => w.table === "chapter_contents").map((w) => (w.payload as { chapter_id: string }).chapter_id);
const untouched = () => {
  expect(m.db.writes).toEqual([]);
  expect(m.model).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(m.charge).not.toHaveBeenCalled();
  expect(m.claim).not.toHaveBeenCalled();
};

describe("a kept entry is refused before anything is written or spent", () => {
  it.each([
    ["generate", () => generate(req({ chapter_id: "prayer" }))],
    ["enrich", () => enrich(req({ chapter_id: "prayer" }))],
    ["rewrite chapter", () => rewriteChapter(req({ chapter_id: "prayer", feedback: "warmer" }))],
    ["rewrite selection", () => rewriteSelection(req({ chapter_id: "prayer", selected_text: "x", feedback: "warmer" }))],
    ...(["draft", "edit", "revise", "final"].map((step) => [`publisher-ready ${step}`, () => runStep(req({ run_id: "run", chapter_id: "prayer", step }))] as [string, () => Promise<Response>])),
  ])("%s", async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("kept_entry");
    untouched();
  });

  it("the pipeline steps refuse on their own too", async () => {
    for (const step of [stepDraft, stepEdit, stepRevise, stepFinal]) {
      await expect(step({ userId: "user", runId: "run", chapterId: "prayer" })).rejects.toThrow("exactly as you wrote it");
    }
    untouched();
  });

  it("rebuilding the outline is refused while the book holds one", async () => {
    const base = m.db.db.from;
    m.db.db.from = (t: string) => {
      const q = base(t) as Record<string, unknown>;
      if (t === "chapters") q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ count: 1, data: null, error: null }).then(ok);
      return q;
    };
    const res = await outline(req({ project_id: "p" }));
    expect(res.status).toBe(409);
    expect(m.rpc).not.toHaveBeenCalled();
    untouched();
  });
});

describe("T.H.E.O. doesn't write a devotional or collection yet", () => {
  const writers: [string, () => Promise<Response>][] = [
    ["generate", () => generate(req({ chapter_id: "a" }))],
    ["generate a foreword", () => generate(req({ type: "foreword", project_id: "p" }))],
    ["enrich", () => enrich(req({ chapter_id: "a" }))],
    ["rewrite chapter", () => rewriteChapter(req({ chapter_id: "a", feedback: "warmer" }))],
    ["rewrite selection", () => rewriteSelection(req({ chapter_id: "a", selected_text: "x", feedback: "warmer" }))],
    ["coherence", () => coherence(req({ project_id: "p" }))],
    ["outline", () => outline(req({ project_id: "p" }))],
    ["outline expand", () => expandOutline(req({ project_id: "p", dry_run: true }))],
    ["publisher-ready run", () => startRun(req({ project_id: "p", draft_only: true }))],
    ["publisher-ready interview", () => interview(req({ run_id: "run", action: "next" }))],
    ["publisher-ready answer", () => interview(req({ run_id: "run", action: "answer", question_id: "q", transcript: "x" }))],
    ["publisher-ready interview room", () => interviewRoom(req({ run_id: "run", action: "start" }))],
    ...(["draft", "edit", "revise", "final"].map((step) => [`publisher-ready ${step}`, () => runStep(req({ run_id: "run", chapter_id: "a", step }))] as [string, () => Promise<Response>])),
  ];
  describe.each(["devotional", "collection"])("%s", (book_format) => {
    it.each(writers)("%s", async (_name, call) => {
      project.book_format = book_format;
      chapters = BOOK().filter((c) => !c.kept);
      const res = await call();
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: ENTRY_WRITING_MESSAGE, code: "entries_not_written_yet" });
      untouched();
      expect(m.checkInk).not.toHaveBeenCalled();
      expect(m.balance).not.toHaveBeenCalled();
    });
  });

  it("a kept entry there still says it is kept", async () => {
    project.book_format = "devotional";
    for (const call of [() => rewriteChapter(req({ chapter_id: "prayer", feedback: "x" })), () => generate(req({ chapter_id: "prayer" })), () => enrich(req({ chapter_id: "prayer" }))]) {
      expect((await (await call()).json()).code).toBe("kept_entry");
    }
    expect(m.checkInk).not.toHaveBeenCalled();
  });

  it("someone else's book gives nothing away", async () => {
    project = null as unknown as typeof project;
    expect((await rewriteSelection(req({ chapter_id: "a", selected_text: "x", feedback: "y" }))).status).toBe(401);
  });

  // Out of Ink stops each one right at the Ink check, so reaching it is proof nothing new stands in front.
  it.each(["chapters", undefined])("a chapters book (format %s) goes on to the Ink check as before", async (book_format) => {
    project.book_format = book_format;
    m.checkInk.mockResolvedValue({ allowed: false, balance: 0, tier: "free" });
    m.balance.mockResolvedValue({ ink_balance: 0, topup_ink: 0 });
    m.db.db.rpc = m.rpc;
    chapters = BOOK().filter((c) => !c.kept);
    // Interview answers aren't gated on Ink, and a new run is priced instead.
    for (const [name, call] of writers.filter(([n]) => n !== "publisher-ready answer" && n !== "publisher-ready interview room")) {
      m.checkInk.mockClear();
      const res = await call();
      expect([name, res.status]).toEqual([name, 402]);
      if (name !== "publisher-ready run") expect(m.checkInk, name).toHaveBeenCalledTimes(1);
    }
  });

  it("an old run in such a book can't be resumed, only closed", async () => {
    project.book_format = "devotional";
    expect(await (await readRun(new NextRequest("https://local.test/x?project_id=p"))).json()).toMatchObject({ entry_book: true, run: null, chapters: [] });
    expect((await startRun(req({ run_id: "run", action: "cancel" }))).status).toBe(200);
  });
});

describe("the author's own hand on a kept entry", () => {
  const prayer = { params: Promise.resolve({ chapterId: "prayer" }) };
  it("a save and a restore each add a version with the exact text, marked the way the database allows", async () => {
    m.db = fakeDb({
      chapters: () => chapters[1],
      projects: () => project,
      // The newest version is 2; the one asked for back is 1.
      chapter_contents: (q) => (q.op === "insert" ? q.payload : filterValue(q, "version") ? { version: 1, content: "The first  text.", word_count: 3 } : [{ version: 2, content: "x", generation_params: { manual_edit: true } }]),
    });
    const typed = "Lord,  hear *me*.\n   Indented.\n\n# not a heading\n ";
    expect((await saveText(req({ content: typed }), prayer)).status).toBe(200);
    expect((await restoreText(req({ version: 1 }), prayer)).status).toBe(200);
    const saves = m.db.writes.filter((w) => w.table === "chapter_contents");
    expect(saves.map((w) => w.op)).toEqual(["insert", "insert"]); // an update would be refused by 039
    expect(saves[0].payload).toMatchObject({ content: typed, generation_params: { manual_edit: true } });
    expect(saves[1].payload).toMatchObject({ content: "The first  text.", version: 3, generation_params: { restored_from: 1 } });
    expect(m.db.writes.some((w) => w.op === "update" && w.table === "chapter_contents")).toBe(false);
  });
});

describe("bulk actions go around it", () => {
  it("smoothing changes its neighbours, never the kept entry", async () => {
    m.model.mockResolvedValue({ text: JSON.stringify([0, 1, 2].map((i) => ({ transition_index: i, revised_closing: "New close", revised_opening: "New open", note: "" }))), usage: { input_tokens: 1, output_tokens: 1 } });
    expect((await coherence(req({ project_id: "p" }))).status).toBe(200);
    expect(written()).toEqual(["a", "b", "b", "c"]);
  });

  it("smoothing doesn't run for one ordinary chapter among kept ones", async () => {
    chapters = [chapter("a", 1), chapter("prayer", 2, { kept: true }), chapter("prayer2", 3, { kept: true })];
    expect((await coherence(req({ project_id: "p" }))).status).toBe(400);
    untouched();
  });

  it("a Publisher-Ready run leaves it out of its list, its price and its finish line", async () => {
    const seen = await (await readRun(new NextRequest("https://local.test/x?project_id=p"))).json();
    expect(seen.chapters.map((c: { id: string }) => c.id)).toEqual(["a", "b", "c"]);
    const withKept = seen.estimate;
    chapters = BOOK().filter((c) => !c.kept);
    expect((await (await readRun(new NextRequest("https://local.test/x?project_id=p"))).json()).estimate).toBe(withKept);
    chapters = BOOK();
    passes = ["a", "b", "c"].map((chapter_id) => ({ chapter_id }));
    expect(await editorFinished("user", "run")).toBe(true);
    passes.pop();
    expect(await editorFinished("user", "run")).toBe(false);
  });

  it("no run starts when everything is kept", async () => {
    chapters = [chapter("prayer", 1, { kept: true })];
    expect((await startRun(req({ project_id: "p" }))).status).toBe(409);
    untouched();
  });

  it("new points are never sent to it", () => {
    const reply = { placements: [{ point: 1, chapter: 2 }, { point: 2, chapter: 3 }] };
    expect(readSortReply(reply, ["k1", "k2"], chapters)).toMatchObject({ additions: [{ chapter_id: "b", key_point_ids: ["k2"] }], unplaced: ["k1"] });
    expect(readApproval({ additions: [{ chapter_id: "prayer", key_point_ids: ["k1"] }] }, ["k1"], chapters).additions).toEqual([]);
  });
});

describe("the book's format and themes", () => {
  it("an ordinary book is created exactly as before, others say what they are", async () => {
    await createProject(req({ title: "A", book_format: "chapters" }));
    await createProject(req({ title: "A" }));
    await createProject(req({ title: "A", book_format: "devotional" }));
    const sent = m.db.writes.map((w) => w.payload as Record<string, unknown>);
    expect(sent[0]).toEqual({ title: "A", description: "", audience: "General", scripture_translation: null, user_id: "user" });
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[2]).toEqual({ ...sent[0], book_format: "devotional" });
  });
  it("formats that aren't ready can't be picked", async () => {
    for (const book_format of ["story", "workbook", "poem", null]) {
      expect((await createProject(req({ title: "A", book_format }))).status).toBe(400);
      expect((await patchProject(req({ book_format }), at)).status).toBe(400);
    }
    expect(m.db.writes).toEqual([]);
  });
  it("a book holding the author's writing can't become a chapters book", async () => {
    project.book_format = "devotional";
    const res = await patchProject(req({ book_format: "chapters", num_chapters: 4 }), at);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("kept_entry");
    expect(m.db.writes).toEqual([]);
    expect((await patchProject(req({ book_format: "collection" }), at)).status).toBe(200);
    chapters = BOOK().filter((c) => !c.kept);
    expect((await patchProject(req({ book_format: "chapters" }), at)).status).toBe(200);
    expect(m.db.writes.map((w) => w.payload)).toEqual([{ book_format: "collection" }, { book_format: "chapters" }]);
  });
  it("a theme is tidied, a kept mark can't be sent", async () => {
    await patchProject(req({ chapter_id: "prayer", theme: "  New \n hope ", kept: false }), at);
    await patchProject(req({ chapter_id: "prayer", theme: " " }), at);
    expect(m.db.writes.map((w) => w.payload)).toEqual([{ theme: "New hope" }, { theme: null }]);
    expect((await patchProject(req({ chapter_id: "prayer", theme: "x".repeat(300) }), at)).status).toBe(400);
  });
  it("renaming a theme touches that theme in that book, and nothing else about its entries", async () => {
    expect((await renameTheme(req({ from: " Morning ", to: "First  light" }), at)).status).toBe(200);
    expect(m.db.writes).toHaveLength(1);
    expect(m.db.writes[0]).toMatchObject({ table: "chapters", op: "update", payload: { theme: "First light" }, filters: [["eq", "project_id", "p"], ["eq", "theme", "Morning"]] });
    for (const body of [{ to: "x" }, { from: " ", to: "x" }, { from: "a", to: "x".repeat(201) }, { from: "a" }]) {
      expect((await renameTheme(req(body), at)).status).toBe(400);
    }
    project = null as unknown as typeof project;
    expect((await renameTheme(req({ from: "a", to: "b" }), at)).status).toBe(404);
    expect(m.db.writes).toHaveLength(1);
  });
  it("every text comes in one request, and only to the book's owner", async () => {
    const res = await readTexts(req({}), at);
    expect((await res.json()).contents.map((c: { chapter_id: string }) => c.chapter_id)).toEqual(["a", "prayer", "b", "c"]);
    project = null as unknown as typeof project;
    expect((await readTexts(req({}), at)).status).toBe(404);
  });
  it("finished writing goes only into a book of entries, untouched", async () => {
    const entries = [{ id: "00000000-0000-4000-8000-000000000001", title: "T", theme: "", content: " Lord,\nhear *me*. " }];
    expect((await addEntries(req({ entries }), at)).status).toBe(409);
    project.book_format = "collection";
    expect((await addEntries(req({ entries }), at)).status).toBe(200);
    expect(m.rpc).toHaveBeenCalledWith("save_kept_entries", { p_project_id: "p", p_user_id: "user", p_entries: [{ ...entries[0], theme: null, word_count: 3 }] });
    m.rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    expect((await addEntries(req({ entries }), at)).status).toBe(500);
  });
});

describe("a new route can't forget", () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? (f.name === "__tests__" ? [] : files(path.join(dir, f.name))) : /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [path.join(dir, f.name)] : []);
  const src = path.resolve(__dirname, "../..");
  const using = (re: RegExp) => files(src).filter((f) => re.test(readFileSync(f, "utf8").replace(/\s+/g, " "))).map((f) => path.relative(src, f).replace(/\\/g, "/")).sort();

  it("every file that adds a version is guarded, or is the author's own hand", () => {
    // Adding one here? Call refuseKept first, and add it to the refusals above.
    expect(using(/from\("chapter_contents"\) ?\.(insert|upsert|update)\(/)).toEqual([
      "app/api/chapter-content/[chapterId]/restore/route.ts", // the author picks an older version
      "app/api/chapter-content/[chapterId]/route.ts", // the author saves in the editor
      "app/api/coherence/route.ts",
      "app/api/generate/route.ts",
      "app/api/voice-match/route.ts", // stores scores beside the text
      "lib/publisher-ready/pipeline.ts",
    ]);
  });
  it("every file that deletes chapters is known", () => {
    expect(using(/from\("chapters"\) ?\.delete\(/)).toEqual(["app/api/generate/route.ts", "app/api/outline/route.ts"]); // foreword only; refused with kept entries
  });
});
