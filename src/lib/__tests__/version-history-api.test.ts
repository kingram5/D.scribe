import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// In-memory stand-in for the Supabase service client: enough of the query
// builder for these routes, with every write recorded so tests can prove what
// was (and wasn't) touched. No network, no real database.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  writes: [] as { op: "insert" | "update" | "delete"; table: string; payload?: Row }[],
  collisions: 0,
  userId: "user-1" as string | null,
}));

vi.mock("@/lib/auth", async () => {
  const { NextResponse } = await import("next/server");
  return {
    requireAuth: async () => db.userId
      ? { user: { id: db.userId }, error: null }
      : { user: null, error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) },
  };
});

vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    from(table: string) {
      let op: "select" | "insert" | "update" | "delete" = "select";
      let payload: Row = {};
      let returnRow = false;
      const filters: ((r: Row) => boolean)[] = [];
      let order: { col: string; asc: boolean } | null = null;
      let limit: number | null = null;
      const rows = () => (db.tables[table] ??= []);
      const run = (): { data: unknown; error: { code?: string; message: string } | null } => {
        if (op === "insert") {
          const all = rows();
          if (table === "chapter_contents" && db.collisions > 0) {
            // A concurrent writer takes the version first.
            db.collisions--;
            all.push({ id: `concurrent-${all.length}`, chapter_id: payload.chapter_id, version: payload.version, content: "concurrent save", word_count: 2, generation_params: { manual_edit: true }, created_at: "2026-11-28T12:00:00Z" });
            return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
          }
          if (table === "chapter_contents" && all.some((r) => r.chapter_id === payload.chapter_id && r.version === payload.version)) {
            return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
          }
          const row = { id: `new-${all.length}`, created_at: "2026-11-28T12:30:00Z", updated_at: "2026-11-28T12:30:00Z", ...payload };
          all.push(row);
          db.writes.push({ op, table, payload });
          return { data: returnRow ? row : null, error: null };
        }
        let out = rows().filter((r) => filters.every((f) => f(r)));
        if (op === "update") { out.forEach((r) => Object.assign(r, payload)); db.writes.push({ op, table, payload }); return { data: null, error: null }; }
        if (op === "delete") { db.tables[table] = rows().filter((r) => !out.includes(r)); db.writes.push({ op, table }); return { data: null, error: null }; }
        if (order) {
          const { col, asc } = order;
          out = [...out].sort((a, b) => (Number(a[col]) - Number(b[col])) * (asc ? 1 : -1));
        }
        if (limit !== null) out = out.slice(0, limit);
        return { data: out, error: null };
      };
      const chain = {
        select() { if (op !== "select") returnRow = true; return chain; },
        eq(col: string, value: unknown) { filters.push((r) => r[col] === value); return chain; },
        not(col: string, _kind: string, list: string) {
          const banned = list.replace(/[()]/g, "").split(",");
          filters.push((r) => !banned.includes(String(r[col])));
          return chain;
        },
        order(col: string, opts?: { ascending?: boolean }) { order = { col, asc: opts?.ascending !== false }; return chain; },
        limit(n: number) { limit = n; return chain; },
        insert(p: Row) { op = "insert"; payload = p; return chain; },
        update(p: Row) { op = "update"; payload = p; return chain; },
        delete() { op = "delete"; return chain; },
        async single() {
          const res = run();
          if (op !== "select") return res;
          const list = res.data as Row[];
          return list.length === 1 ? { data: list[0], error: null } : { data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } };
        },
        async maybeSingle() {
          const list = run().data as Row[];
          return { data: list[0] ?? null, error: null };
        },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) { return Promise.resolve(run()).then(resolve, reject); },
      };
      return chain;
    },
  }),
}));

import { versionLabel, parseVersion, restoreBlockedReason, hasKeepableEdits, FALLBACK_LABEL } from "@/lib/version-history";
import { chapterBusyReason, isRecent, BUSY_WINDOW_MS } from "@/lib/version-history-server";
import { createServerClient } from "@/lib/supabase";
import { GET as listVersions } from "../../app/api/chapter-content/[chapterId]/versions/route";
import { GET as getVersion } from "../../app/api/chapter-content/[chapterId]/versions/[version]/route";
import { POST as restore } from "../../app/api/chapter-content/[chapterId]/restore/route";

const NOW = Date.parse("2026-11-28T12:30:00Z");
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

function seed() {
  db.tables = {
    projects: [
      { id: "proj-1", user_id: "user-1" },
      { id: "proj-2", user_id: "user-2" },
    ],
    chapters: [
      { id: "ch-1", project_id: "proj-1", chapter_number: 1, status: "edited", updated_at: minutesAgo(60) },
      { id: "ch-fw", project_id: "proj-1", chapter_number: 0, status: "generated", updated_at: minutesAgo(60) },
      { id: "ch-other", project_id: "proj-2", chapter_number: 1, status: "generated", updated_at: minutesAgo(60) },
    ],
    // Stored out of order on purpose: the API must still answer newest first.
    chapter_contents: [
      { id: "c3", chapter_id: "ch-1", version: 3, content: "Third text, polished.", word_count: 3, generation_params: { coherence_pass: true, scores: { voice_match: 80, reads_human: 90, version: 3, computed_at: "x" } }, created_at: "2026-11-20T10:00:00Z" },
      { id: "c1", chapter_id: "ch-1", version: 1, content: "First draft text here.", word_count: 4, generation_params: { pipeline: "publisher_ready", step: "draft", model: "sonnet5" }, created_at: "2026-11-18T10:00:00Z" },
      { id: "c4", chapter_id: "ch-1", version: 4, content: "My own edit.", word_count: 3, generation_params: { manual_edit: true }, created_at: "2026-11-21T10:00:00Z" },
      { id: "c2", chapter_id: "ch-1", version: 2, content: "Revised text.", word_count: 2, generation_params: { pipeline: "publisher_ready", step: "revise" }, created_at: "2026-11-19T10:00:00Z" },
      { id: "c5", chapter_id: "ch-1", version: 5, content: "   ", word_count: 0, generation_params: {}, created_at: "2026-11-22T10:00:00Z" },
      { id: "c6", chapter_id: "ch-1", version: 6, content: "Final checked text.", word_count: 3, generation_params: { pipeline: "publisher_ready", step: "final" }, created_at: "2026-11-23T10:00:00Z" },
      { id: "x1", chapter_id: "ch-other", version: 1, content: "Someone else's book.", word_count: 3, generation_params: { creative_freedom: 50, audience: "General", target_words: 3000 }, created_at: "2026-11-18T10:00:00Z" },
    ],
    pr_runs: [],
    pr_chapter_passes: [],
    style_deltas: [],
    edit_events: [],
  };
  db.writes = [];
  db.collisions = 0;
  db.userId = "user-1";
}

const ctx = (chapterId: string, version?: string) => ({ params: Promise.resolve(version === undefined ? { chapterId } : { chapterId, version }) }) as never;
const getReq = (url: string) => new NextRequest(`https://local.test${url}`);
const postReq = (chapterId: string, body: unknown) => new NextRequest(`https://local.test/api/chapter-content/${chapterId}/restore`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body),
});
const snapshot = (chapterId = "ch-1") => JSON.parse(JSON.stringify(db.tables.chapter_contents.filter((r) => r.chapter_id === chapterId)));

beforeEach(() => {
  seed();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

describe("version labels", () => {
  it.each([
    [{ coherence_pass: true }, "Polish pass"],
    [{ coherence_pass: true, scores: { voice_match: 1 } }, "Polish pass"],
    [{ audience: "General", creative_freedom: 50, target_words: 3000 }, "Generated"],
    [{ audience: "General", creative_freedom: 50, target_words: 3000, include_enrichments: true }, "Generated"],
    [{ pipeline: "publisher_ready", step: "draft", model: "sonnet5" }, "First draft"],
    [{ pipeline: "publisher_ready", step: "revise", model: "opus55" }, "Revised"],
    [{ pipeline: "publisher_ready", step: "final" }, "Final check"],
    [{ pipeline: "publisher_ready", step: "edit" }, FALLBACK_LABEL],
    [{ pipeline: "publisher_ready" }, FALLBACK_LABEL],
    [{ creative_freedom: 50, type: "foreword" }, "Foreword written"],
    [{ manual_edit: true }, "Your edit"],
    [{ manual_edit: true, scores: { voice_match: 1 } }, "Your edit"],
    [{ restored_from: 3 }, "Restored from version 3"],
    [{ restored_from: 3, scores: { voice_match: 1 } }, "Restored from version 3"],
    [{ rewrite: true, rewrite_mode: "full_chapter" }, "Rewritten"],
    [{}, FALLBACK_LABEL],
    [{ scores: { voice_match: 1 } }, FALLBACK_LABEL],
    [{ restored_from: "3" }, FALLBACK_LABEL],
    [{ restored_from: 0 }, FALLBACK_LABEL],
    [null, FALLBACK_LABEL],
    [undefined, FALLBACK_LABEL],
    ["manual_edit", FALLBACK_LABEL],
    [[{ manual_edit: true }], FALLBACK_LABEL],
  ])("%j -> %s", (params, label) => {
    expect(versionLabel(params)).toBe(label);
  });

  it("parses only positive whole version numbers", () => {
    expect(parseVersion(4)).toBe(4);
    expect(parseVersion("12")).toBe(12);
    for (const bad of [0, -1, 1.5, "1.5", "abc", "", null, undefined, {}, "9999999999", 2_147_483_648]) {
      expect(parseVersion(bad)).toBeNull();
    }
  });

  it("offers 'Save my edits first' only for unsaved text that can actually be saved", () => {
    expect(hasKeepableEdits(false, "A real unsaved sentence")).toBe(true);
    expect(hasKeepableEdits(true, "Saved text")).toBe(false);
    // An emptied page can't be saved (PATCH refuses empty), so it must not block a restore.
    expect(hasKeepableEdits(false, "")).toBe(false);
    expect(hasKeepableEdits(false, "  \n\n ")).toBe(false);
  });

  it("names why a restore has to wait in this tab, revision first", () => {
    const idle = { saving: false, rewriting: false, magicEditing: false, revisionRunning: false };
    expect(restoreBlockedReason(idle)).toBeNull();
    expect(restoreBlockedReason({ ...idle, saving: true })).toMatch(/saving/);
    expect(restoreBlockedReason({ ...idle, rewriting: true })).toMatch(/rewrite/);
    expect(restoreBlockedReason({ ...idle, magicEditing: true })).toMatch(/Magic Edit/);
    expect(restoreBlockedReason({ saving: true, rewriting: true, magicEditing: true, revisionRunning: true })).toMatch(/final draft/);
  });
});

describe("GET versions (list)", () => {
  it("lists newest first with plain labels and no chapter text", async () => {
    const res = await listVersions(getReq("/api/chapter-content/ch-1/versions"), ctx("ch-1"));
    expect(res.status).toBe(200);
    const { versions } = await res.json();
    expect(versions.map((v: { version: number }) => v.version)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(versions.map((v: { label: string }) => v.label)).toEqual(["Final check", FALLBACK_LABEL, "Your edit", "Polish pass", "Revised", "First draft"]);
    expect(versions[0]).toEqual({ version: 6, created_at: "2026-11-23T10:00:00Z", word_count: 3, label: "Final check" });
    for (const v of versions) {
      expect(Object.keys(v).sort()).toEqual(["created_at", "label", "version", "word_count"]);
    }
  });

  it("returns an empty list for a chapter with nothing saved", async () => {
    db.tables.chapter_contents = [];
    const res = await listVersions(getReq("/api/chapter-content/ch-1/versions"), ctx("ch-1"));
    expect(await res.json()).toEqual({ versions: [] });
  });
});

describe("GET versions/[version] (preview)", () => {
  it("returns one version's text by number", async () => {
    const res = await getVersion(getReq("/api/chapter-content/ch-1/versions/2"), ctx("ch-1", "2"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: 2, created_at: "2026-11-19T10:00:00Z", word_count: 2, label: "Revised", content: "Revised text." });
  });

  it("404s an unknown version and 400s a malformed one", async () => {
    expect((await getVersion(getReq("/api/chapter-content/ch-1/versions/99"), ctx("ch-1", "99"))).status).toBe(404);
    expect((await getVersion(getReq("/api/chapter-content/ch-1/versions/abc"), ctx("ch-1", "abc"))).status).toBe(400);
    expect((await getVersion(getReq("/api/chapter-content/ch-1/versions/0"), ctx("ch-1", "0"))).status).toBe(400);
  });
});

describe("ownership: the only wall in front of the service client", () => {
  it("someone else's chapter reads as missing on list, preview and restore, and nothing is written", async () => {
    const before = snapshot("ch-other");
    const list = await listVersions(getReq("/api/chapter-content/ch-other/versions"), ctx("ch-other"));
    const preview = await getVersion(getReq("/api/chapter-content/ch-other/versions/1"), ctx("ch-other", "1"));
    const restored = await restore(postReq("ch-other", { version: 1 }), ctx("ch-other"));
    for (const res of [list, preview, restored]) {
      expect([401, 404]).toContain(res.status);
      expect(JSON.stringify(await res.json())).not.toContain("Someone else's book");
    }
    expect(db.writes).toEqual([]);
    expect(snapshot("ch-other")).toEqual(before);
  });

  it("a missing chapter is a 404 and a signed-out caller is a 401", async () => {
    expect((await listVersions(getReq("/api/chapter-content/nope/versions"), ctx("nope"))).status).toBe(404);
    expect((await restore(postReq("nope", { version: 1 }), ctx("nope"))).status).toBe(404);
    db.userId = null;
    expect((await listVersions(getReq("/api/chapter-content/ch-1/versions"), ctx("ch-1"))).status).toBe(401);
    expect((await getVersion(getReq("/api/chapter-content/ch-1/versions/1"), ctx("ch-1", "1"))).status).toBe(401);
    expect((await restore(postReq("ch-1", { version: 1 }), ctx("ch-1"))).status).toBe(401);
    expect(db.writes).toEqual([]);
  });
});

describe("POST restore", () => {
  it("inserts a new newest version with the old text, leaves every old row untouched", async () => {
    const before = snapshot();
    const res = await restore(postReq("ch-1", { version: 2 }), ctx("ch-1"));
    expect(res.status).toBe(200);
    const row = await res.json();
    expect(row).toMatchObject({ chapter_id: "ch-1", version: 7, content: "Revised text.", word_count: 2 });
    expect(row.generation_params).toEqual({ restored_from: 2 });

    const after = snapshot();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(before.length + 1);
    // Only writes: the one insert and PATCH's chapter status. No deletes, no
    // chapter_contents updates, nothing for editorial memory.
    expect(db.writes).toEqual([
      { op: "insert", table: "chapter_contents", payload: { chapter_id: "ch-1", content: "Revised text.", word_count: 2, generation_params: { restored_from: 2 }, version: 7 } },
      { op: "update", table: "chapters", payload: { status: "edited" } },
    ]);
    expect(db.tables.style_deltas).toEqual([]);
    expect(db.tables.edit_events).toEqual([]);
  });

  it("re-reads and retries when another save takes the version first (23505)", async () => {
    db.collisions = 1;
    const res = await restore(postReq("ch-1", { version: 1 }), ctx("ch-1"));
    expect(res.status).toBe(200);
    const row = await res.json();
    expect(row.version).toBe(8);
    expect(row.content).toBe("First draft text here.");
    const versions = db.tables.chapter_contents.filter((r) => r.chapter_id === "ch-1").map((r) => r.version);
    expect(versions.filter((v) => v === 7)).toHaveLength(1); // the concurrent save, kept
    expect(db.tables.chapter_contents.filter((r) => (r.generation_params as Row)?.restored_from === 1)).toHaveLength(1);
  });

  it("gives up after three collisions with a 500 and writes nothing of its own", async () => {
    db.collisions = 3;
    const res = await restore(postReq("ch-1", { version: 1 }), ctx("ch-1"));
    expect(res.status).toBe(500);
    expect(db.writes).toEqual([]);
  });

  it("refuses the current version, an empty version, an unknown version and a bad body", async () => {
    const current = await restore(postReq("ch-1", { version: 6 }), ctx("ch-1"));
    expect(current.status).toBe(409);
    expect((await current.json()).error).toMatch(/already your current version/);
    expect((await restore(postReq("ch-1", { version: 5 }), ctx("ch-1"))).status).toBe(409);
    expect((await restore(postReq("ch-1", { version: 42 }), ctx("ch-1"))).status).toBe(404);
    expect((await restore(postReq("ch-1", { version: "two" }), ctx("ch-1"))).status).toBe(400);
    expect((await restore(postReq("ch-1", "{not json"), ctx("ch-1"))).status).toBe(400);
    expect(db.writes).toEqual([]);
  });
});

describe("POST restore while work is running", () => {
  const liveRun = (status: string, updatedMinutesAgo: number) => {
    db.tables.pr_runs.push({ id: "run-1", project_id: "proj-1", user_id: "user-1", status, created_at: minutesAgo(120), updated_at: minutesAgo(updatedMinutesAgo) });
  };

  it("409s while a generation is writing this chapter", async () => {
    Object.assign(db.tables.chapters[0], { status: "generating", updated_at: minutesAgo(1) });
    const res = await restore(postReq("ch-1", { version: 2 }), ctx("ch-1"));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ reason: "busy", error: expect.stringMatching(/being written right now/) });
    expect(db.writes).toEqual([]);
  });

  it("does not stay locked by a generation that died hours ago", async () => {
    Object.assign(db.tables.chapters[0], { status: "generating", updated_at: minutesAgo(90) });
    expect((await restore(postReq("ch-1", { version: 2 }), ctx("ch-1"))).status).toBe(200);
  });

  it.each(["drafting", "editing", "revising", "checking"])("409s while a Publisher-Ready step (%s) hasn't finished this chapter", async (status) => {
    liveRun(status, 2);
    const res = await restore(postReq("ch-1", { version: 2 }), ctx("ch-1"));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/Publisher-Ready/);
    expect(db.writes).toEqual([]);
  });

  it("allows it once that step's pass for this chapter is recorded", async () => {
    liveRun("revising", 2);
    db.tables.pr_chapter_passes.push({ id: "p1", run_id: "run-1", chapter_id: "ch-1", step: "revise" });
    expect((await restore(postReq("ch-1", { version: 2 }), ctx("ch-1"))).status).toBe(200);
  });

  it("ignores interviewing, finished, cancelled and stale runs, and the foreword", async () => {
    for (const [status, age] of [["interviewing", 1], ["done", 1], ["cancelled", 1], ["revising", 30]] as const) {
      seed();
      liveRun(status, age);
      expect((await restore(postReq("ch-1", { version: 2 }), ctx("ch-1"))).status).toBe(200);
    }
    seed();
    liveRun("revising", 1);
    db.tables.chapter_contents.push(
      { id: "f1", chapter_id: "ch-fw", version: 1, content: "Foreword one.", word_count: 2, generation_params: { creative_freedom: 50, type: "foreword" }, created_at: "2026-11-18T10:00:00Z" },
      { id: "f2", chapter_id: "ch-fw", version: 2, content: "Foreword edit.", word_count: 2, generation_params: { manual_edit: true }, created_at: "2026-11-19T10:00:00Z" },
    );
    expect((await restore(postReq("ch-fw", { version: 1 }), ctx("ch-fw"))).status).toBe(200);
  });

  it("only looks at the caller's own run on this project", async () => {
    db.tables.pr_runs.push({ id: "run-x", project_id: "proj-1", user_id: "user-2", status: "revising", created_at: minutesAgo(5), updated_at: minutesAgo(1) });
    const reason = await chapterBusyReason(createServerClient(), "user-1", { id: "ch-1", project_id: "proj-1", chapter_number: 1, status: "edited", updated_at: minutesAgo(60) }, NOW);
    expect(reason).toBeNull();
  });

  it("treats a timestamp as recent only inside the window, and an unreadable one as busy", () => {
    expect(isRecent(minutesAgo(1), NOW)).toBe(true);
    expect(isRecent(new Date(NOW - BUSY_WINDOW_MS).toISOString(), NOW)).toBe(false);
    expect(isRecent(minutesAgo(10), NOW)).toBe(false);
    expect(isRecent(null, NOW)).toBe(true);
    expect(isRecent("not a date", NOW)).toBe(true);
  });
});
