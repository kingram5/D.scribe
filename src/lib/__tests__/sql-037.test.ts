import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/**
 * Runs migration 037 (Ink caps) for real, in an embedded Postgres, on top of the
 * real Ink migrations. The first test shows the hole it closes.
 */

const sql = (f: string) => readFileSync(path.resolve(__dirname, "../../../supabase", f), "utf8");
const STUB = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid as 'select null::uuid' language sql;
create table projects (id uuid primary key);
create table deleted_account_emails (email_hash text primary key);
create table stripe_events (id text primary key, status text, created_at timestamptz default now());
create function update_updated_at() returns trigger as $$ begin new.updated_at = now(); return new; end $$ language plpgsql;
`;
const BEFORE = ["004_ink_system", "006_tts_metering", "012_ink_reset_and_tts_gate", "017_ink_concurrency_and_pricing", "018_ink_reservations", "023_topups", "027_ink_meter_v2"];
const FREE = "11111111-1111-4111-8111-111111111111";
const PAID = "22222222-2222-4222-8222-222222222222";
const BOOK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOOK2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let db: PGlite;
const one = async <T,>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows[0];
const migrate = () => db.exec(sql("migrations/037_ink_caps.sql"));

async function wallet(user: string) {
  const r = await one<{ b: string; t: string; l: string }>(`select ink_balance b, topup_ink t, lifetime_used l from ink_balances where user_id = $1`, [user]);
  return { monthly: Number(r.b), topup: Number(r.t), used: Number(r.l) };
}
const setWallet = (user: string, monthly: number, topup = 0, tier = "free") =>
  db.query(`insert into ink_balances (user_id, ink_balance, topup_ink, tier) values ($1,$2,$3,$4)
            on conflict (user_id) do update set ink_balance = $2, topup_ink = $3, tier = $4`, [user, monthly, topup, tier]);
/** 1,000 Sonnet output tokens = $0.015 = 1.53 Ink. */
const quoteRun = (user: string, out = 2000) => db.query(`select deduct_ink_v2($1, null, 'enrich', 'sonnet', 0, $2)`, [user, out]);
const lastUsage = () => one<{ billed_ink: string | null; uncollected_ink: string; flat_ink_cost: string | null; ink_cost: string }>(`select * from ink_usage order by created_at desc limit 1`);
const claim = async (step: string, ref = "", book = BOOK, at: string | null = null, user = FREE) =>
  (await one<{ r: string }>(`select claim_free_analysis($1,$2,$3,$4,$5) r`, [user, book, step, ref, at])).r;
const finish = (step: string, ref: string, ok: boolean) => db.query(`select finish_free_analysis($1,$2,$3,$4)`, [FREE, step, ref, ok]);
const quote = async (user = FREE) => (await one<{ r: boolean }>(`select claim_free_quote($1) r`, [user])).r;
const daily = async (user: string) => one<{ out_allowed: boolean; out_scope: string | null; out_user_usd: string }>(`select * from check_daily_spend($1)`, [user]);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const m of BEFORE) {
    // 023 widens what this returns, which Postgres only allows after a drop.
    if (m === "023_topups") await db.exec("drop function ensure_ink_balance(uuid, text[])");
    await db.exec(sql(`migrations/${m}.sql`));
  }
  await db.query(`insert into auth.users values ($1), ($2)`, [FREE, PAID]);
  await db.query(`insert into projects values ($1), ($2)`, [BOOK, BOOK2]);
}, 60_000);

describe("037: a run that costs more than the wallet holds", () => {
  it("was refused and left the balance whole before 037; after it, takes what is left", async () => {
    await setWallet(FREE, 2);
    await expect(quoteRun(FREE)).rejects.toThrow(/Insufficient/);
    expect((await wallet(FREE)).monthly).toBe(2);

    await migrate();
    await quoteRun(FREE);
    expect(await wallet(FREE)).toEqual({ monthly: 0, topup: 0, used: 2 });
    const u = await lastUsage();
    expect(Number(u.billed_ink)).toBe(2);
    expect(Number(u.uncollected_ink)).toBeCloseTo(1.06, 4);
  });

  it("charges the full price, monthly first then extra Ink, when the wallet can pay", async () => {
    await migrate();
    await setWallet(PAID, 1, 10, "premium");
    await quoteRun(PAID);
    const w = await wallet(PAID);
    expect(w.monthly).toBe(0);
    expect(w.topup).toBeCloseTo(7.94, 4);
    expect(Number((await lastUsage()).uncollected_ink)).toBe(0);
  });

  it("empties monthly and extra Ink together, never below zero", async () => {
    await migrate();
    await setWallet(PAID, 1, 1, "premium");
    await quoteRun(PAID);
    expect(await wallet(PAID)).toEqual({ monthly: 0, topup: 0, used: 2 });
  });

  it("holds for the flat charge and both older charge functions", async () => {
    await migrate();
    await setWallet(FREE, 2);
    await db.query(`select deduct_ink_flat($1, null, 'transcribe', 'deepgram', 5)`, [FREE]);
    expect((await wallet(FREE)).monthly).toBe(0);
    let u = await lastUsage();
    expect([Number(u.billed_ink), Number(u.flat_ink_cost), Number(u.uncollected_ink)]).toEqual([2, 5, 3]);

    await setWallet(FREE, 2);
    await db.query(`select deduct_ink($1, null, 'enrich', 'sonnet', 4000, 1000)`, [FREE]);
    expect((await wallet(FREE)).monthly).toBe(0);
    u = await lastUsage();
    expect(Number(u.uncollected_ink)).toBeCloseTo(Number(u.ink_cost) - 2, 4);

    for (const fn of ["settle_ink_reservation", "settle_ink_reservation_v2"]) {
      await setWallet(FREE, 3);
      const r = await one<{ reservation_id: string }>(`select * from reserve_ink($1, 'analyze', 3)`, [FREE]);
      await db.query(`select ${fn}($1, null, 'analyze', 'haiku', 0, 20000)`, [r.reservation_id]);
      expect((await wallet(FREE)).monthly).toBe(0);
    }
  });

  it("never spends Ink another running request is holding", async () => {
    await migrate();
    await setWallet(FREE, 5);
    const a = await one<{ reservation_id: string }>(`select * from reserve_ink($1, 'analyze', 3)`, [FREE]);
    await db.query(`select * from reserve_ink($1, 'voice_profile', 1)`, [FREE]);
    await db.query(`select settle_ink_reservation_v2($1, null, 'analyze', 'sonnet', 0, 9000)`, [a.reservation_id]);
    expect((await wallet(FREE)).monthly).toBe(1);
  });
});

describe("037: a free account's one analysis", () => {
  beforeEach(async () => { await migrate(); await setWallet(FREE, 10); });

  it("lets every part, a resumed run and the voice step through as one analysis", async () => {
    for (const p of ["r1:0", "r1:1", "r2:0"]) {
      expect(await claim("chunk", p)).toBe("ok");
      await finish("chunk", p, true);
    }
    expect(await claim("voice")).toBe("ok");
    await finish("voice", "", true);
  });

  it("does not read the same part twice", async () => {
    await claim("chunk", "r1:0");
    await finish("chunk", "r1:0", true);
    expect(await claim("chunk", "r1:0")).toBe("skip");
  });

  it("stops at a second book, and at a recording added after it finished", async () => {
    await claim("chunk", "r1:0", BOOK, "2026-12-01T00:00:00Z");
    await finish("chunk", "r1:0", true);
    expect(await claim("chunk", "x:0", BOOK2)).toBe("limit");
    await claim("voice");
    await finish("voice", "", true);
    expect(await claim("chunk", "r2:0", BOOK, "2099-01-01T00:00:00Z")).toBe("limit");
    // a part of an earlier recording that never got read still belongs to it
    expect(await claim("chunk", "r1:1", BOOK, "2026-12-01T00:00:00Z")).toBe("ok");
  });

  it("gives an unreadable part three tries, then moves on", async () => {
    for (let i = 0; i < 3; i++) expect(await claim("chunk", "r1:0")).toBe("ok");
    expect(await claim("chunk", "r1:0")).toBe("skip");
  });

  it("hands the whole analysis back when the first call never happened", async () => {
    await claim("chunk", "r1:0");
    await finish("chunk", "r1:0", false);
    expect(await claim("chunk", "x:0", BOOK2)).toBe("ok");
  });
});

describe("037: two quote searches, and who the limits apply to", () => {
  beforeEach(migrate);

  it("allows two, refuses the third, and gives a failed one back", async () => {
    await setWallet(FREE, 10);
    expect([await quote(), await quote(), await quote()]).toEqual([true, true, false]);
    await db.query(`select release_free_quote($1)`, [FREE]);
    expect([await quote(), await quote()]).toEqual([true, false]);
  });

  it("lifts both limits for a plan or an Ink pack, and puts them back after a refund", async () => {
    await setWallet(PAID, 100, 0, "premium");
    for (let i = 0; i < 5; i++) expect(await quote(PAID)).toBe(true);
    expect(await claim("chunk", "a:0", BOOK, null, PAID)).toBe("ok");
    expect(await claim("chunk", "b:0", BOOK2, null, PAID)).toBe("ok");

    await setWallet(FREE, 10);
    await quote(); await quote();
    expect(await quote()).toBe(false);
    await db.query(`insert into topup_purchases (user_id, sku, stripe_session_id, amount_cents, granted) values ($1,'ink_pack','cs_1',2000,'{}')`, [FREE]);
    expect(await quote()).toBe(true);
    await db.exec(`update topup_purchases set status = 'clawed_back'`);
    expect(await quote()).toBe(false);
  });
});

describe("037: daily ceilings", () => {
  beforeEach(migrate);
  const spend = (user: string, usd: number, ago = "1 hour") =>
    db.query(`insert into ink_usage (user_id, operation, model, billed_ink, uncollected_ink, created_at) values ($1,'enrich','sonnet',0,$2, now() - $3::interval)`, [user, usd * 102, ago]);

  it("stops a free account at 25 cents, counting cost nobody paid for", async () => {
    await setWallet(FREE, 10);
    await spend(FREE, 0.24);
    expect((await daily(FREE)).out_allowed).toBe(true);
    await spend(FREE, 0.02);
    expect(await daily(FREE)).toMatchObject({ out_allowed: false, out_scope: "user" });
  });

  it("forgets spend older than 24 hours", async () => {
    await setWallet(FREE, 10);
    await spend(FREE, 5, "25 hours");
    expect((await daily(FREE)).out_allowed).toBe(true);
  });

  it("gives a paying account room for a full Publisher-Ready book, and stops it at $20", async () => {
    await setWallet(PAID, 1500, 0, "premium");
    await spend(PAID, 12);
    expect((await daily(PAID)).out_allowed).toBe(true);
    await spend(PAID, 8);
    expect((await daily(PAID)).out_scope).toBe("user");
  });

  it("pauses everyone at the site ceiling, and a one-line update moves it", async () => {
    await setWallet(PAID, 1500, 0, "premium");
    for (let i = 0; i < 5; i++) await spend(FREE, 10);
    expect(await daily(PAID)).toMatchObject({ out_allowed: false, out_scope: "site" });
    await db.exec(`update ink_meter_settings set value = 100 where key = 'daily_usd_site'`);
    expect((await daily(PAID)).out_allowed).toBe(true);
  });

  it("counts an unreadable reply without charging for it", async () => {
    await setWallet(FREE, 10);
    await db.query(`select log_unbilled_ink($1, null, 'analyze', 'haiku', 0, 10000)`, [FREE]);
    expect((await wallet(FREE)).monthly).toBe(10);
    expect(Number((await daily(FREE)).out_user_usd)).toBeCloseTo(0.05, 4);
  });
});

describe("037: safety", () => {
  it("can be run twice, is closed to signed-in browsers, and rolls back to the old behavior", async () => {
    await migrate();
    await migrate();
    for (const f of ["deduct_ink_v2(uuid, uuid, text, text, integer, integer, integer, integer)", "claim_free_quote(uuid)", "release_free_quote(uuid)", "check_daily_spend(uuid)", "finish_free_analysis(uuid, text, text, boolean)"]) {
      const r = await one<{ a: boolean; s: boolean }>(`select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('service_role', $1, 'execute') s`, [f]);
      expect(r).toEqual({ a: false, s: true });
    }
    await db.exec(sql("rollbacks/037_ink_caps_rollback.sql"));
    await setWallet(FREE, 2);
    await expect(quoteRun(FREE)).rejects.toThrow(/Insufficient/);
  });
});
