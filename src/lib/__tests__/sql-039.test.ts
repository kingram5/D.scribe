import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** Runs 036, 032's outline rebuild and 039 for real, in an embedded Postgres. */
const read = (p: string) => readFileSync(path.resolve(__dirname, "../../../supabase", p), "utf8");
const STUB = /const STUB = `([\s\S]*?)`;/.exec(readFileSync(path.resolve(__dirname, "sql-036.test.ts"), "utf8"))![1];
const REBUILD = /create or replace function replace_project_outline\([\s\S]*?\$\$ language plpgsql[^;]*;/.exec(read("migrations/032_chatgpt_book_plans.sql"))![0];
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [P, KYLE, BOB, OLD] = [uid(1), uid(3), uid(4), uid(10)];
const PRAYER = "  Lord, teach me to wait.\nNot the waiting that watches the clock,\n\n* but the kind that rests.\n> Amen.\n---";
const entry = (n: number, over = {}) => ({ id: uid(100 + n), title: `Prayer ${n}`, theme: n % 2 ? "Waiting" : "", content: `${PRAYER} ${n}`, word_count: 20, ...over });
let db: PGlite;
const save = (entries: unknown, user = KYLE) => db.query<{ save_kept_entries: number }>("select save_kept_entries($1,$2,$3)", [P, user, JSON.stringify(entries)]);
const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
const texts = async () => (await rows<{ content: string }>("select cc.content from chapter_contents cc join chapters c on c.id=cc.chapter_id where c.kept order by c.chapter_number, cc.version")).map((r) => r.content);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(`alter table chapters add constraint chapters_status_check check (status in ('outlined','generating','generated','edited')), add column if not exists created_at timestamptz default now();
    alter table chapter_contents add column word_count int not null default 0, add column generation_params jsonb not null default '{}', add unique (chapter_id, version);
    create table outline_snapshots (id uuid primary key default gen_random_uuid(), project_id uuid, user_id uuid, reason text, chapters jsonb, created_at timestamptz default now());`);
  await db.exec(read("migrations/036_deleted_chapters.sql"));
  await db.exec(REBUILD);
  await db.exec(`insert into projects (id,user_id) values ('${P}','${KYLE}');
    insert into chapters (id,project_id,chapter_number,sort_order,title,status) values ('${OLD}','${P}',1,0,'Old','generated');
    insert into chapter_contents (chapter_id,content,version) values ('${OLD}','old text',1);`);
  await db.exec(read("migrations/039_book_formats.sql"));
  await db.exec(read("migrations/039_book_formats.sql")); // re-runnable
});

describe("migration 039", () => {
  it("leaves every existing book a chapters book with nothing kept", async () => {
    expect(await rows("select book_format from projects")).toEqual([{ book_format: "chapters" }]);
    expect(await rows("select kept, theme from chapters")).toEqual([{ kept: false, theme: null }]);
    await db.exec("insert into chapter_contents (chapter_id,content,version) values ('" + OLD + "','rewritten',2)");
    await expect(db.exec("update projects set book_format='poem'")).rejects.toThrow("projects_book_format_check");
  });

  it("saves 75 pieces after the last chapter, text exactly as sent, and adds nothing on a repeat", async () => {
    const batch = Array.from({ length: 75 }, (_, i) => entry(i + 1));
    expect((await save(batch)).rows[0].save_kept_entries).toBe(75);
    expect((await save(batch)).rows[0].save_kept_entries).toBe(0);
    expect(await texts()).toEqual(batch.map((b) => b.content));
    const saved = await rows<{ chapter_number: number; theme: string | null; status: string }>("select chapter_number, theme, status from chapters where kept order by chapter_number");
    expect(saved.map((r) => r.chapter_number)).toEqual(Array.from({ length: 75 }, (_, i) => i + 2));
    expect(saved[0]).toEqual({ chapter_number: 2, theme: "Waiting", status: "edited" });
    expect(saved[1].theme).toBeNull();
  });

  it("is all or nothing, and only for the book's owner", async () => {
    await expect(save([entry(1), entry(2, { content: " \n " })])).rejects.toThrow("invalid_entries");
    await expect(save([entry(1), entry(2, { title: "" })])).rejects.toThrow("invalid_entries");
    await expect(save([entry(1)], BOB)).rejects.toThrow("project_not_found");
    await expect(save({ id: 1 })).rejects.toThrow("invalid_entries");
    expect(await texts()).toEqual([]);
  });

  it("takes a new version of a kept entry only from the author", async () => {
    await save([entry(1)]);
    const add = (v: number, params: object) => db.query("insert into chapter_contents (chapter_id,content,version,generation_params) values ($1,'new',$2,$3)", [uid(101), v, JSON.stringify(params)]);
    for (const params of [{}, { coherence_pass: true }, { rewrite: true }, { pipeline: "publisher_ready" }, { manual_edit: false }]) {
      await expect(add(2, params)).rejects.toThrow("kept_entry");
    }
    await expect(db.exec("update chapter_contents set content='x' where version=1 and chapter_id='" + uid(101) + "'")).rejects.toThrow("kept_entry");
    await db.exec(`update chapter_contents set generation_params = generation_params || '{"scores":1}' where chapter_id='${uid(101)}'`); // voice-match notes are fine
    await add(2, { manual_edit: true });
    await add(3, { restored_from: 1 });
    expect((await texts())[0]).toBe(entry(1).content);
  });

  it("survives an outline rebuild, can be set aside and brought back, and goes with its book", async () => {
    await save([entry(1)]);
    await expect(db.query("select replace_project_outline($1,$2,$3)", [P, KYLE, '[{"title":"New"}]'])).rejects.toThrow("kept_entry");
    await expect(db.exec(`delete from chapters where project_id='${P}'`)).rejects.toThrow("kept_entry");
    expect(await rows("select title from chapters order by chapter_number")).toEqual([{ title: "Old" }, { title: "Prayer 1" }]);
    const board = (ops: object) => db.query("select save_outline_board($1,$2,$3)", [P, KYLE, JSON.stringify(ops)]);
    await board({ delete_chapters: [uid(101)] });
    await board({ add_chapters: [{ id: uid(101), title: "Prayer 1" }] });
    expect(await rows(`select kept, theme from chapters where id='${uid(101)}'`)).toEqual([{ kept: true, theme: "Waiting" }]);
    expect(await texts()).toEqual([entry(1).content]);
    await board({ delete_chapters: [uid(101)] });
    await save([entry(2)]);
    await db.exec(`delete from projects where id='${P}'`);
    expect(await rows("select 1 from chapters")).toEqual([]);
    expect(await rows("select 1 from chapter_contents")).toEqual([]);
  });

  it("still rebuilds the outline of a book with nothing kept", async () => {
    await db.query("select replace_project_outline($1,$2,$3)", [P, KYLE, '[{"title":"New"}]']);
    expect(await rows("select title from chapters")).toEqual([{ title: "New" }]);
  });

  it("rolls back, keeping the text", async () => {
    await save([entry(1)]);
    await db.exec(read("rollbacks/039_book_formats_rollback.sql"));
    await db.exec(read("rollbacks/039_book_formats_rollback.sql"));
    expect(await rows("select content from chapter_contents where content like '%Lord%'")).toHaveLength(1);
    await expect(db.exec("select kept from chapters")).rejects.toThrow();
  });
});
