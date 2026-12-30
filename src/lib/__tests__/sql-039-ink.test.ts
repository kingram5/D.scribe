import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** Migration 039 on top of the real schema, with the real Ink settlement: kept and charged together, or neither. */
const DIR = path.resolve(__dirname, "../../../supabase/migrations");
const ROLES = `create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;create schema extensions;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,created_at timestamptz default now());
create function auth.uid() returns uuid as 'select null::uuid' language sql;create function auth.role() returns text as 'select null::text' language sql;create function auth.jwt() returns jsonb as 'select null::jsonb' language sql;
create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid,bucket_id text,name text,owner uuid);
create function storage.foldername(text) returns text[] as 'select string_to_array($1,''/'')' language sql;create publication supabase_realtime;`;
const DANA = "11111111-1111-4111-8111-111111111111";
const EVE = "22222222-2222-4222-8222-222222222222";
// 3,000 in and 2,000 out on Sonnet: $0.039 x 102.
const COST = 3.978;
let db: PGlite;
let book: string;
let tape: string;

const one = async <T>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows[0];
const hold = async (user = DANA) => (await one<{ id: string }>(`select reservation_id id from reserve_ink($1,'analyze',3)`, [user])).id;
const charge = (id: string, extra = {}) => ({ reservation_id: id, operation: "analyze", model: "sonnet", input_tokens: 3000, output_tokens: 2000, cache_read_tokens: 0, cache_write_tokens: 0, v2: true, ...extra });
const cut = async (c: object | null, entries: object[] = [{ title: "a", spans: [] }, { title: "b", spans: [] }]) =>
  (await one<{ n: number }>(`select save_entry_cut($1,$2,$3,$4,150,$5) n`, [book, DANA, tape, JSON.stringify(entries), c && JSON.stringify(c)])).n;
const group = async (themes: object[], ideas: object[], c: object | null, target = 5) =>
  (await one<{ ok: boolean }>(`select save_entry_ideas($1,$2,$3,$4,$5,$6) ok`, [book, DANA, target, JSON.stringify(themes), JSON.stringify(ideas), c && JSON.stringify(c)])).ok;
const wallet = async () => {
  const b = await one<{ b: string }>(`select ink_balance b from ink_balances where user_id=$1`, [DANA]);
  const u = (await db.query<{ billed: string; operation: string; project_id: string }>(`select billed_ink billed, operation, project_id from ink_usage where user_id=$1`, [DANA])).rows;
  return { left: Number(b.b), charges: u.map((x) => Number(x.billed)) };
};
const rows = async () => (await db.query<{ id: string; title: string; theme: string | null }>(`select id, title, theme from chapters where project_id=$1 order by chapter_number`, [book])).rows;
const status = async (id: string) => (await one<{ s: string }>(`select status s from ink_reservations where id=$1`, [id])).s;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(ROLES);
  const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort((a, b) => Number(a.startsWith("2026")) - Number(b.startsWith("2026")) || a.localeCompare(b));
  for (const f of files) {
    if (f.startsWith("023")) await db.exec("drop function if exists ensure_ink_balance(uuid, text[])");
    // A few early files need things only Supabase has; what this test uses is checked right after.
    await db.exec(readFileSync(path.join(DIR, f), "utf8").replace(/create extension[^;]*;/gi, "")).catch(() => db.exec("rollback").catch(() => {}));
  }
  expect((await one<{ n: number }>(`select count(*)::int n from pg_proc where proname in ('save_entry_cut','save_entry_ideas','settle_ink_reservation_v2','settle_ink_reservation','reserve_ink')`)).n).toBe(5);
  await db.query(`insert into auth.users (id) values ($1), ($2)`, [DANA, EVE]);
}, 120_000);

beforeEach(async () => {
  await db.exec("delete from ink_usage; delete from ink_reservations; delete from projects; delete from ink_balances");
  await db.query(`insert into ink_balances (user_id, ink_balance, tier) values ($1,100,'premium'), ($2,100,'premium')`, [DANA, EVE]);
  book = (await one<{ id: string }>(`insert into projects (user_id, title, book_format) values ($1,'t','collection') returning id`, [DANA])).id;
  const up = (await one<{ id: string }>(`insert into audio_uploads (project_id, file_path, file_name) values ($1,'x','x') returning id`, [book])).id;
  tape = (await one<{ id: string }>(`insert into transcripts (project_id, audio_upload_id, full_text) values ($1,$2,'a b') returning id`, [book, up])).id;
});

describe("charging for a batch of prayers", () => {
  const texts = async (version = 0) => (await rows()).map((r) => ({ id: r.id, how: "improved", spans: [], version, content: r.title + "!", words: 1, params: {} }));
  const save = async (t: object[], c: object | null) => (await one<{ n: number }>(`select save_entry_texts($1,$2,$3,$4) n`, [book, DANA, JSON.stringify(t), c && JSON.stringify(c)])).n;
  beforeEach(async () => { await cut(null); await db.query(`update projects set entry_mode='improve' where id=$1`, [book]); });

  it("takes it once: the second tab saves nothing and pays nothing", async () => {
    const [a, b] = [await hold(), await hold()];
    const t = await texts();
    expect(await save(t, charge(a, { asked: 2 }))).toBe(2);
    expect(await save(t, charge(b, { asked: 2 }))).toBe(0);
    expect((await wallet()).charges).toEqual([COST]);
    expect(await status(b)).toBe("active");
  });

  it("charges only for the ones that were kept", async () => {
    const t = await texts();
    expect(await save(t.slice(0, 1), charge(await hold(), { asked: 2 }))).toBe(1);
    expect((await wallet()).charges).toEqual([COST / 2]);
  });

  it("not enough Ink: nothing saved, nothing taken. The author's own words are always free", async () => {
    await db.query(`update ink_balances set ink_balance = 3.5 where user_id=$1`, [DANA]);
    const t = await texts();
    await expect(save(t, charge(await hold(), { asked: 2 }))).rejects.toThrow("Insufficient Ink");
    expect((await one<{ n: number }>(`select count(*)::int n from chapter_contents`)).n).toBe(0);
    await db.query(`update projects set entry_mode='keep' where id=$1`, [book]);
    expect(await save(t.map((x) => ({ ...x, how: "as_is" })), null)).toBe(2);
    expect(await wallet()).toEqual({ left: 3.5, charges: [] });
  });
});

describe("charging for a cut", () => {
  it("takes what the call used, with the prayers", async () => {
    const id = await hold();
    expect(await cut(charge(id))).toBe(2);
    expect(await wallet()).toEqual({ left: 100 - COST, charges: [COST] });
    expect(await status(id)).toBe("settled");
  });

  it("two tabs cutting the same recording: one set of prayers, one charge", async () => {
    const [a, b] = [await hold(), await hold()];
    expect(await cut(charge(a))).toBe(2);
    expect(await cut(charge(b))).toBe(-1);
    expect(await cut(charge(a))).toBe(-1);
    await db.query(`select release_ink_reservation($1)`, [b]);
    expect(await rows()).toHaveLength(2);
    expect((await wallet()).charges).toEqual([COST]);
    expect(await status(b)).toBe("released");
  });

  it("a save that breaks halfway keeps nothing and takes nothing", async () => {
    const id = await hold();
    await expect(cut(charge(id), [{ title: "a", spans: [] }, { title: null, spans: [] }])).rejects.toThrow();
    expect(await rows()).toEqual([]);
    expect(await wallet()).toEqual({ left: 100, charges: [] });
    // And the same recording can be tried again, charged then.
    expect(await cut(charge(id))).toBe(2);
    expect((await wallet()).charges).toEqual([COST]);
  });

  it("not enough Ink for what it used: no prayers, no charge, still waiting to be sorted", async () => {
    await db.query(`update ink_balances set ink_balance = 3.5 where user_id=$1`, [DANA]);
    const id = await hold();
    await expect(cut(charge(id))).rejects.toThrow("Insufficient Ink");
    expect(await rows()).toEqual([]);
    expect(await wallet()).toEqual({ left: 3.5, charges: [] });
    expect((await one<{ c: unknown }>(`select entries_cut_at c from transcripts where id=$1`, [tape])).c).toBeNull();
  });

  it("refuses a hold that ran out, was used, or is someone else's, and saves nothing on it", async () => {
    const old = await hold();
    await db.query(`update ink_reservations set expires_at = now() - interval '1 minute' where id=$1`, [old]);
    await expect(cut(charge(old))).rejects.toThrow("unavailable");
    await expect(cut(charge(await hold(EVE)))).rejects.toThrow("unavailable");
    expect(await rows()).toEqual([]);
    expect((await wallet()).charges).toEqual([]);
  });

  it("follows the old meter when that is the one switched on, and charges nothing without a model call", async () => {
    await cut(charge(await hold(), { v2: false }));
    const before = 100 - (await wallet()).left;
    expect(before).toBeGreaterThan(0);
    expect(before).not.toBeCloseTo(COST);
    const t2 = tape;
    await db.query(`update transcripts set entries_cut_at = null where id=$1`, [t2]);
    expect(await cut(null, [])).toBe(0);
    expect(100 - (await wallet()).left).toBeCloseTo(before);
  });
});

describe("charging for themes and ideas", () => {
  const idea = (title: string) => ({ theme: "Rest", title });
  beforeEach(async () => { await cut(null, ["a", "b", "c"].map((title) => ({ title, spans: [] }))); });

  it("groups, fills only the open places, and charges once however often it lands", async () => {
    const [a, b, c] = await rows();
    const themes = [{ id: a.id, theme: "Work" }, { id: b.id, theme: "Rest" }, { id: c.id, theme: "Work" }];
    const ideas = ["1", "2", "3"].map(idea);
    const [x, y] = [await hold(), await hold()];
    expect(await group(themes, ideas, charge(x))).toBe(true);
    expect(await group(themes, ideas, charge(y))).toBe(false);
    expect((await rows()).map((r) => r.title + r.theme)).toEqual(["aWork", "cWork", "bRest"]);
    expect((await db.query<{ title: string }>(`select title from entry_ideas where project_id=$1 order by sort_order`, [book])).rows.map((r) => r.title)).toEqual(["1", "2"]);
    expect((await wallet()).charges).toEqual([COST]);
    expect(await status(y)).toBe("active");
  });

  it("never moves a theme, or a prayer the author placed while it was thinking", async () => {
    const [a, b, c] = await rows();
    await db.query(`select arrange_entries($1,$2,$3)`, [book, DANA, JSON.stringify([{ id: c.id, theme: "Mine" }, { id: a.id, theme: null }, { id: b.id, theme: null }])]);
    await group([{ id: c.id, theme: "Work" }, { id: a.id, theme: "Work" }, { id: b.id, theme: "Mine" }], [], null);
    expect((await rows()).map((r) => r.title + r.theme)).toEqual(["cMine", "bMine", "aWork"]);
  });

  it("short on Ink: the prayers stay as they were, ungrouped and not charged", async () => {
    await db.query(`update ink_balances set ink_balance = 3.5 where user_id=$1`, [DANA]);
    const [a] = await rows();
    await expect(group([{ id: a.id, theme: "Work" }], [idea("1")], charge(await hold()))).rejects.toThrow("Insufficient Ink");
    expect((await rows()).map((r) => r.theme)).toEqual([null, null, null]);
    expect((await wallet()).charges).toEqual([]);
  });
});
