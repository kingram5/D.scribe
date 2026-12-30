import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** Runs migration 039 (books of short entries) for real, in an embedded Postgres. */
const STUB = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid as 'select null::uuid' language sql;
create table projects (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null default 'Untitled');
create table transcripts (id uuid primary key default gen_random_uuid(), project_id uuid not null references projects(id) on delete cascade);
create table chapters (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references projects(id) on delete cascade,
  chapter_number int not null, title text not null, summary text not null default '', key_point_ids jsonb not null default '[]',
  target_word_count int not null default 4000,
  status text not null default 'outlined' check (status in ('outlined','generating','generated','edited')),
  sort_order int not null default 0, unique (project_id, chapter_number));
create table chapter_contents (
  id uuid primary key default gen_random_uuid(), chapter_id uuid not null references chapters(id) on delete cascade,
  content text not null default '', word_count integer not null default 0, generation_params jsonb not null default '{}',
  version integer not null default 1, unique (chapter_id, version));
`;
const sql = (p: string) => readFileSync(path.resolve(__dirname, "../../../supabase", p), "utf8");
const MIGRATION = sql("migrations/039_prayer_books.sql");
const DANA = "11111111-1111-4111-8111-111111111111";
const EVE = "22222222-2222-4222-8222-222222222222";
let db: PGlite;
let book: string;
let tape: string;

const one = async <T>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows[0];
const span = (text: string) => ({ transcript_id: tape, seg: 0, start: 0, end: text.length, text });
const cut = async (entries: { title: string }[], t = tape, user = DANA) =>
  (await one<{ n: number }>(`select save_entry_cut($1,$2,$3,$4,150) n`, [book, user, t, JSON.stringify(entries.map((e) => ({ ...e, spans: [span(e.title)] })))])).n;
const list = async () => (await db.query<{ id: string; title: string; theme: string | null; chapter_number: number; source_spans: unknown }>(
  `select id, title, theme, chapter_number, source_spans from chapters where project_id=$1 order by chapter_number`, [book])).rows;
const arrange = async (order: { id: string; theme: string | null }[], user = DANA) =>
  (await one<{ ok: boolean }>(`select arrange_entries($1,$2,$3) ok`, [book, user, JSON.stringify(order)])).ok;
const idea = async (title: string, extra: Record<string, unknown> = {}) => {
  const r = { project_id: book, theme: "Grief", title, ...extra };
  const k = Object.keys(r);
  return (await one<{ id: string }>(`insert into entry_ideas (${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(r))).id;
};

beforeEach(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(MIGRATION);
  book = (await one<{ id: string }>(`insert into projects (user_id, book_format) values ($1,'collection') returning id`, [DANA])).id;
  tape = (await one<{ id: string }>(`insert into transcripts (project_id) values ($1) returning id`, [book])).id;
});

describe("migration 039 in a real Postgres", () => {
  it("runs twice, and leaves every book there is a chapters book", async () => {
    await db.exec(MIGRATION);
    const p = await one<{ book_format: string }>(`insert into projects (user_id) values ($1) returning book_format`, [DANA]);
    expect(p.book_format).toBe("chapters");
    await expect(db.query(`insert into projects (user_id, book_format) values ($1,'novel')`, [DANA])).rejects.toThrow();
  });

  it("saves 60 entries from one recording, and never cuts it twice", async () => {
    const sixty = Array.from({ length: 60 }, (_, i) => ({ title: `Prayer ${i + 1}` }));
    expect(await cut(sixty)).toBe(60);
    expect(await cut(sixty)).toBe(-1);
    const rows = await list();
    expect(rows.map((r) => r.chapter_number)).toEqual(sixty.map((_, i) => i + 1));
    expect(rows[59].source_spans).toEqual([span("Prayer 60")]);
  });

  it("refuses another person's book, and a chapters book", async () => {
    await expect(cut([{ title: "x" }], tape, EVE)).rejects.toThrow("not_an_entry_book");
    await db.query(`update projects set book_format='chapters'`);
    await expect(cut([{ title: "x" }])).rejects.toThrow("not_an_entry_book");
    expect(await list()).toEqual([]);
  });

  it("numbers entries theme by theme, and leaves the foreword alone", async () => {
    await db.query(`insert into chapters (project_id, chapter_number, title) values ($1,0,'Foreword')`, [book]);
    await cut(["a", "b", "c", "d"].map((title) => ({ title })));
    const [, a, b, c, d] = await list();
    expect(await arrange([{ id: a.id, theme: "Work" }, { id: b.id, theme: "Grief" }, { id: c.id, theme: "Work" }, { id: d.id, theme: "Grief" }])).toBe(true);
    expect((await list()).map((r) => `${r.chapter_number}${r.title}`)).toEqual(["0Foreword", "1a", "2c", "3b", "4d"]);
  });

  it("refuses an order that misses an entry, repeats one, or names a stranger's", async () => {
    await cut([{ title: "a" }, { title: "b" }]);
    const [a, b] = await list();
    expect(await arrange([{ id: a.id, theme: "x" }])).toBe(false);
    expect(await arrange([{ id: a.id, theme: "x" }, { id: a.id, theme: "x" }])).toBe(false);
    expect(await arrange([{ id: a.id, theme: "x" }, { id: b.id, theme: "x" }, { id: EVE, theme: "x" }])).toBe(false);
    expect((await list()).map((r) => r.theme)).toEqual([null, null]);
  });

  it("puts a talked-through idea under its own theme, next to its neighbours", async () => {
    await cut([{ title: "a" }, { title: "b" }]);
    const [a, b] = await list();
    await arrange([{ id: a.id, theme: "Grief" }, { id: b.id, theme: "Work" }]);
    const talk = (await one<{ id: string }>(`insert into transcripts (project_id) values ($1) returning id`, [book])).id;
    const id = await idea("For the empty chair", { pick: "talk", transcript_id: talk });
    expect(await cut([{ title: "chair" }, { title: "also" }], talk)).toBe(2);
    const rows = await list();
    expect(rows.map((r) => [r.title, r.theme])).toEqual([["also", null], ["a", "Grief"], ["chair", "Grief"], ["b", "Work"]]);
    expect((await one<{ chapter_id: string }>(`select chapter_id from entry_ideas where id=$1`, [id])).chapter_id).toBe(rows[2].id);
  });

  it("opens the idea again when nothing came of the talk", async () => {
    const id = await idea("x", { pick: "talk", transcript_id: tape });
    expect(await cut([])).toBe(0);
    expect(await one(`select pick, transcript_id from entry_ideas where id=$1`, [id])).toEqual({ pick: null, transcript_id: null });
  });

  it("writes in only the ideas picked for writing, once", async () => {
    await idea("written", { pick: "write", sort_order: 1 });
    await idea("talked", { pick: "talk" });
    await idea("open");
    await idea("dropped", { pick: "write", skipped: true });
    const done = async () => (await one<{ n: number }>(`select add_picked_ideas($1,$2,150) n`, [book, DANA])).n;
    expect(await done()).toBe(1);
    expect(await done()).toBe(0);
    expect((await list()).map((r) => [r.title, r.theme, r.source_spans])).toEqual([["written", "Grief", null]]);
  });

  it("adds one made by hand from leftover words, under the theme it was given", async () => {
    await cut([{ title: "a" }, { title: "b" }]);
    const [a, b] = await list();
    await arrange([{ id: a.id, theme: "Grief" }, { id: b.id, theme: "Work" }]);
    await db.query(`select add_entry($1,$2,'kept','Grief',$3,150)`, [book, DANA, JSON.stringify([span("kept")])]);
    expect((await list()).map((r) => r.title)).toEqual(["a", "kept", "b"]);
    await expect(db.query(`select add_entry($1,$2,'x',null,'[]',150)`, [book, EVE])).rejects.toThrow("not_an_entry_book");
  });

  it("closes the gap when entries go, and does not offer their idea again", async () => {
    await cut(["a", "b", "c"].map((title) => ({ title })));
    const [, b] = await list();
    const id = await idea("b", { pick: "write", chapter_id: b.id });
    expect((await one<{ n: number }>(`select remove_entries($1,$2,$3) n`, [book, DANA, [b.id]])).n).toBe(1);
    expect((await list()).map((r) => `${r.chapter_number}${r.title}`)).toEqual(["1a", "2c"]);
    expect(await one(`select skipped, chapter_id from entry_ideas where id=$1`, [id])).toEqual({ skipped: true, chapter_id: null });
    expect((await one<{ n: number }>(`select add_picked_ideas($1,$2,150) n`, [book, DANA])).n).toBe(0);
  });

  describe("two that look the same", () => {
    const settle = async (a: string, b: string, drop: string | null, user = DANA) =>
      (await one<{ ok: boolean }>(`select settle_repeat($1,$2,$3,$4,$5) ok`, [book, user, a, b, drop])).ok;
    const kept = async () => (await db.query<{ k: string[] }>(`select kept_beside k from chapters where project_id=$1 order by chapter_number`, [book])).rows.map((r) => r.k);

    it("drops the one the author didn't keep, once, and closes the gap", async () => {
      await cut(["a", "b", "c"].map((title) => ({ title })));
      const [a, b] = await list();
      expect(await settle(a.id, b.id, b.id)).toBe(true);
      expect((await list()).map((r) => `${r.chapter_number}${r.title}`)).toEqual(["1a", "2c"]);
      // The same page open twice: the other tab's tap must not take away the one that was kept.
      expect(await settle(a.id, b.id, a.id)).toBe(false);
      expect(await list()).toHaveLength(2);
    });

    it("remembers keeping both, however often it is tapped", async () => {
      await cut(["a", "b", "c"].map((title) => ({ title })));
      const [a, b, c] = await list();
      expect(await settle(a.id, b.id, null)).toBe(true);
      expect(await settle(a.id, b.id, null)).toBe(true);
      expect(await settle(a.id, c.id, null)).toBe(true);
      expect(await kept()).toEqual([[b.id, c.id], [], []]);
      expect(await list()).toHaveLength(3);
    });

    it("touches nothing for another person, a third prayer, one prayer named twice, or the foreword", async () => {
      await db.query(`insert into chapters (project_id, chapter_number, title) values ($1,0,'Foreword')`, [book]);
      await cut(["a", "b", "c"].map((title) => ({ title })));
      const [f, a, b, c] = await list();
      await expect(settle(a.id, b.id, b.id, EVE)).rejects.toThrow("not_an_entry_book");
      expect(await settle(a.id, b.id, c.id)).toBe(false);
      expect(await settle(a.id, a.id, a.id)).toBe(false);
      expect(await settle(f.id, a.id, a.id)).toBe(false);
      expect(await list()).toHaveLength(4);
    });
  });

  describe("the text of a prayer", () => {
    const entry = async (id: string) => one<{ status: string; entry_mode: string | null; source_spans: unknown }>(`select status, entry_mode, source_spans from chapters where id=$1`, [id]);
    const versions = async (id: string) => (await db.query<{ content: string }>(`select content from chapter_contents where chapter_id=$1 order by version`, [id])).rows.map((r) => r.content);
    const text = (id: string, content: string, extra: object = {}) => ({ id, how: "as_is", spans: [span(content)], version: 0, content, words: 1, params: { entry: { how: "as_is" } }, ...extra });
    const save = async (texts: object[], user = DANA) => (await one<{ n: number }>(`select save_entry_texts($1,$2,$3) n`, [book, user, JSON.stringify(texts)])).n;
    const mode = async (id: string | null, m: string, user = DANA) => (await one<{ ok: boolean }>(`select set_entry_mode($1,$2,$3,$4) ok`, [book, user, id, m])).ok;

    it("is saved once, however many tabs send it, and an edit by hand is never written over", async () => {
      await cut(["a", "b"].map((title) => ({ title })));
      const [a, b] = await list();
      expect(await save([text(a.id, "a"), text(b.id, "b")])).toBe(2);
      expect(await save([text(a.id, "a"), text(b.id, "b")])).toBe(0);
      await db.query(`insert into chapter_contents (chapter_id, content, version) values ($1,'mine',2)`, [a.id]);
      expect(await save([text(a.id, "a", { version: 1 }), text(b.id, "b", { version: 1 })])).toBe(1);
      expect(await versions(a.id)).toEqual(["a", "mine"]);
      expect((await entry(a.id)).status).toBe("generated");
    });

    it("is not saved when the words or the choice changed while it was written", async () => {
      await cut(["a", "b", "c"].map((title) => ({ title })));
      const [a, b, c] = await list();
      await mode(b.id, "improve");
      expect(await save([text(a.id, "a", { spans: [span("other")] }), text(b.id, "b"), text(c.id, "c", { how: "improved" }), text(c.id, " ")])).toBe(0);
      expect(await save([text(b.id, "b, better", { how: "improved", spans: [span("b")] })])).toBe(1);
      const blank = (await one<{ id: string }>(`insert into chapters (project_id, chapter_number, title) values ($1,9,'x') returning id`, [book])).id;
      expect(await save([text(blank, "x", { spans: null })])).toBe(0);
      expect(await save([text(blank, "x", { spans: null, how: "written" })])).toBe(1);
      await expect(save([text(a.id, "a")], EVE)).rejects.toThrow("not_an_entry_book");
    });

    it("follows the book, one prayer can differ, and setting the book sets all of them", async () => {
      await cut(["a", "b"].map((title) => ({ title })));
      const [a, b] = await list();
      const blank = (await one<{ id: string }>(`insert into chapters (project_id, chapter_number, title) values ($1,9,'x') returning id`, [book])).id;
      expect(await one(`select entry_mode, entry_feel from projects where id=$1`, [book])).toEqual({ entry_mode: "keep", entry_feel: null });
      expect(await mode(a.id, "improve")).toBe(true);
      expect(await mode(blank, "improve")).toBe(false);
      expect([(await entry(a.id)).entry_mode, (await entry(b.id)).entry_mode]).toEqual(["improve", null]);
      await expect(mode(a.id, "rewrite")).rejects.toThrow();
      expect(await mode(null, "improve")).toBe(true);
      expect((await entry(a.id)).entry_mode).toBeNull();
      await expect(mode(null, "keep", EVE)).rejects.toThrow("not_an_entry_book");
      // An edit by hand is final until the choice for that one prayer really changes.
      await db.query(`update chapters set status='edited' where id=$1`, [b.id]);
      await mode(b.id, "improve");
      expect((await entry(b.id)).status).toBe("edited");
      await mode(b.id, "keep");
      expect((await entry(b.id)).status).toBe("outlined");
    });

    it("loses a sentence only when it still reads the way the author saw it", async () => {
      await cut([{ title: "a" }]);
      const [a] = await list();
      const trim = async (from: object[], to: object[], user = DANA) => (await one<{ ok: boolean }>(`select trim_entry($1,$2,$3,$4,$5) ok`, [book, user, a.id, JSON.stringify(from), JSON.stringify(to)])).ok;
      expect(await trim([span("other")], [span("x")])).toBe(false);
      expect(await trim([span("a")], [])).toBe(false);
      expect(await trim([span("a")], [span("x")])).toBe(true);
      expect((await entry(a.id)).source_spans).toEqual([span("x")]);
      await expect(trim([span("x")], [span("y")], EVE)).rejects.toThrow("not_an_entry_book");
    });
  });

  it("keeps browsers away from the functions, and the ideas behind row security", async () => {
    const r = await db.query<{ proname: string; a: boolean; s: boolean }>(
      `select proname, has_function_privilege('authenticated', oid, 'execute') a, has_function_privilege('service_role', oid, 'execute') s
         from pg_proc where proname in ('save_entry_cut','arrange_entries','add_picked_ideas','add_entry','remove_entries','regroup_entries','lock_entry_book','settle_repeat','save_entry_ideas','settle_entry_ink','set_entry_mode','save_entry_texts','trim_entry')`);
    expect(r.rows).toHaveLength(13);
    expect(r.rows.every((f) => !f.a)).toBe(true);
    expect(r.rows.filter((f) => f.s).map((f) => f.proname).sort()).toEqual(["add_entry", "add_picked_ideas", "arrange_entries", "remove_entries", "save_entry_cut", "save_entry_ideas", "save_entry_texts", "set_entry_mode", "settle_repeat", "trim_entry"]);
    expect((await one<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relname='entry_ideas'`)).relrowsecurity).toBe(true);
  });

  it("rolls back to what was there, keeping the entries, and goes on again", async () => {
    await cut([{ title: "a" }]);
    await db.exec(sql("rollbacks/039_prayer_books_rollback.sql"));
    const cols = (await db.query<{ c: string }>(`select column_name c from information_schema.columns where table_schema='public'`)).rows.map((r) => r.c);
    for (const c of ["book_format", "theme", "source_spans", "kept_beside", "entries_cut_at", "entry_mode", "entry_feel"]) expect(cols).not.toContain(c);
    expect((await one<{ n: number }>(`select count(*)::int n from chapters`)).n).toBe(1);
    await db.exec(MIGRATION);
  });
});
