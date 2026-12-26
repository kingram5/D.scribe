import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** Runs migration 036 for real, in an embedded Postgres, on the columns it touches. */
const STUB = `
create role anon; create role authenticated; create role service_role;
create table projects (id uuid primary key, user_id uuid not null, narrative_tracker jsonb);
create table key_points (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  transcript_id uuid,
  title text not null, summary text not null,
  supporting_quotes jsonb not null default '[]', tags jsonb not null default '[]',
  relevance_score real not null default 0.8,
  created_at timestamptz not null default now()
);
create table chapters (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  chapter_number integer not null, title text not null, summary text not null default '',
  key_point_ids jsonb not null default '[]', blended_key_point_ids jsonb default '[]',
  target_word_count integer not null default 3000,
  status text not null default 'outlined', sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (project_id, chapter_number)
);
create table chapter_contents (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references chapters(id) on delete cascade,
  content text not null, version integer not null
);`;
const MIGRATION = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/036_deleted_chapters.sql"), "utf8");
const ROLLBACK = readFileSync(path.resolve(__dirname, "../../../supabase/rollbacks/036_deleted_chapters_rollback.sql"), "utf8");

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [P, OTHER, KYLE, BOB] = [uid(1), uid(2), uid(3), uid(4)];
const [FW, A, B, C] = [uid(10), uid(11), uid(12), uid(13)];
const [K1, K2, K3] = [uid(21), uid(22), uid(23)];
let db: PGlite;

const save = (ops: object, user = KYLE, project = P) => db.query("select save_outline_board($1,$2,$3)", [project, user, JSON.stringify(ops)]);
const book = async () => (await db.query<{ s: string }>(`select chapter_number || ':' || title || '/' || sort_order s from chapters where project_id='${P}' order by chapter_number`)).rows.map((r) => r.s);
const points = async () => (await db.query<{ title: string }>(`select title from key_points where project_id='${P}' order by title`)).rows.map((r) => r.title);
const one = async <T>(sql: string) => (await db.query<T>(sql)).rows[0];

beforeEach(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // re-runnable
  await db.exec(`
    insert into projects values ('${P}','${KYLE}','{"covered_points":["one","two"],"chapter_summaries":[{"title":"A"},{"title":"B"}]}'), ('${OTHER}','${BOB}',null);
    insert into key_points (id, project_id, title, summary) values ('${K1}','${P}','one',''),('${K2}','${P}','two',''),('${K3}','${P}','three','');
    insert into chapters (id, project_id, chapter_number, sort_order, title, key_point_ids, status) values
      ('${FW}','${P}',0,-1,'Foreword','[]','generated'), ('${A}','${P}',1,0,'A','["${K1}"]','generated'),
      ('${B}','${P}',2,1,'B','["${K2}"]','edited'), ('${C}','${P}',3,2,'C','["${K3}"]','outlined');
    insert into chapter_contents (chapter_id, content, version) values ('${A}','first',1),('${A}','second',2);`);
});

describe("migration 036", () => {
  it("sets a deleted chapter aside with its text, versions and points, and closes the gap", async () => {
    await save({ delete_chapters: [A] });
    expect(await book()).toEqual(["0:Foreword/-1", "1:B/0", "2:C/1"]);
    expect(await points()).toEqual(["three", "two"]);
    expect((await one<{ n: number }>(`select count(*)::int n from chapter_contents where chapter_id='${A}'`)).n).toBe(2);
    const t = (await one<{ t: { covered_points: string[]; chapter_summaries: { title: string }[] } }>(`select narrative_tracker t from projects where id='${P}'`)).t;
    expect(t).toEqual({ covered_points: ["two"], chapter_summaries: [{ title: "B" }] });
  });

  it("puts it back where it was, and sending the same save twice changes nothing", async () => {
    await save({ delete_chapters: [A] });
    const back = { add_points: [{ id: K1, title: "one", summary: "" }], add_chapters: [{ id: A, title: "A", key_point_ids: [K1] }], order: [A, B, C] };
    await save(back);
    await save(back);
    expect(await book()).toEqual(["0:Foreword/-1", "1:A/0", "2:B/1", "3:C/2"]);
    expect(await points()).toEqual(["one", "three", "two"]);
    const row = await one<{ status: string; deleted_from: null }>(`select status, deleted_from from chapters where id='${A}'`);
    expect(row).toEqual({ status: "generated", deleted_from: null });
  });

  it("keeps points that moved to another chapter in a merge", async () => {
    await save({ edit_chapters: [{ id: A, title: "A & B", key_point_ids: [K1, K2] }], delete_chapters: [B] });
    expect(await book()).toEqual(["0:Foreword/-1", "1:A & B/0", "2:C/1"]);
    expect(await points()).toEqual(["one", "three", "two"]);
  });

  it("deletes a single point, remembers its chapter, and takes it off that chapter", async () => {
    // As the board sends it: the chapter's shorter list and the delete together.
    const ops = { edit_chapters: [{ id: B, key_point_ids: [] }], delete_points: [K2] };
    await save(ops);
    await save(ops);
    expect(await points()).toEqual(["one", "three"]);
    expect((await one<{ k: string[] }>(`select key_point_ids k from chapters where id='${B}'`)).k).toEqual([]);
    expect((await one<{ c: string }>(`select deleted_chapter c from key_points where id='${K2}'`)).c).toBe(B);
  });

  it("saves new chapters and points in the order sent, leaving unmentioned chapters in place", async () => {
    const [N, K] = [uid(30), uid(31)];
    await save({ add_points: [{ id: K, title: "new", summary: "" }], add_chapters: [{ id: N, title: "N", key_point_ids: [K] }], order: [N, A, C] });
    expect(await book()).toEqual(["0:Foreword/-1", "1:N/0", "2:B/1", "3:A/2", "4:C/3"]);
  });

  it("is all or nothing", async () => {
    await save({ delete_chapters: [B] });
    await expect(save({ delete_chapters: [A], edit_chapters: [{ id: B, title: "x" }] })).rejects.toThrow("outline_changed");
    expect(await book()).toEqual(["0:Foreword/-1", "1:A/0", "2:C/1"]);
  });

  it("won't delete a chapter mid-write, but will once that write is long dead", async () => {
    await db.exec(`update chapters set status='generating' where id='${A}'`);
    await expect(save({ delete_chapters: [A] })).rejects.toThrow("chapter_being_written");
    await db.exec(`update chapters set updated_at=now() - interval '1 hour' where id='${A}'`);
    await save({ delete_chapters: [A] });
    expect(await book()).toHaveLength(3);
  });

  it("brings a foreword back as the foreword, and refuses a second one", async () => {
    await save({ delete_chapters: [FW] });
    expect(await book()).toEqual(["1:A/0", "2:B/1", "3:C/2"]);
    await save({ add_chapters: [{ id: FW }] });
    expect((await book())[0]).toBe("0:Foreword/-1");
    await save({ delete_chapters: [FW] });
    await db.exec(`insert into chapters (project_id, chapter_number, title) values ('${P}',0,'Newer')`);
    await expect(save({ add_chapters: [{ id: FW }] })).rejects.toThrow("foreword_exists");
  });

  it("stays inside the caller's own book", async () => {
    await expect(save({ delete_chapters: [A] }, BOB)).rejects.toThrow("project_not_found");
    await save({ delete_chapters: [A], delete_points: [K1] }, BOB, OTHER);
    await expect(save({ add_chapters: [{ id: A }] }, BOB, OTHER)).rejects.toThrow("outline_changed");
    await expect(save({ add_points: [{ id: K1, title: "x" }] }, BOB, OTHER)).rejects.toThrow("outline_changed");
    expect(await book()).toHaveLength(4);
  });

  it("wipes what was set aside when the book is deleted", async () => {
    await save({ delete_chapters: [A], delete_points: [K2] });
    await db.exec(`delete from projects where id='${P}'`);
    const n = await one<{ n: number }>("select (select count(*) from chapters) + (select count(*) from key_points) + (select count(*) from chapter_contents) as n");
    expect(Number(n.n)).toBe(0);
  });

  it("rolls back only when nothing is set aside", async () => {
    await save({ delete_chapters: [A] });
    await expect(db.exec(ROLLBACK)).rejects.toThrow("still set aside");
    await save({ add_points: [{ id: K1, title: "one" }], add_chapters: [{ id: A }] });
    await db.exec(ROLLBACK);
  });
});
