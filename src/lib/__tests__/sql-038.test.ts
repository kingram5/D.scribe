import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** Runs migration 038 (free first chapter) for real, in an embedded Postgres, on top of 037. */

const sql = (f: string) => readFileSync(path.resolve(__dirname, "../../../supabase", f), "utf8");
const U = "11111111-1111-4111-8111-111111111111";
const PAID = "22222222-2222-4222-8222-222222222222";
const BOOK = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HASH = ["h1"];

let db: PGlite;
const one = async <T,>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows[0];
const migrate = () => db.exec(sql("migrations/038_free_chapter.sql"));
const claim = async (step: string, ref = "", user = U, hashes: string[] | null = HASH) =>
  (await one<{ r: string }>(`select claim_free_chapter_step($1,$2,$3,$4) r`, [user, step, ref, hashes])).r;
const finish = (step: string, ref: string, outcome: string, out = 1000, user = U) =>
  db.query(`select finish_free_chapter_step($1,$2,$3,$4,$5,'generate','sonnet',0,$6)`, [user, step, ref, outcome, BOOK, out]);
const audio = async (ref: string, minutes: number, user = U) =>
  Number((await one<{ r: string }>(`select cover_free_chapter_audio($1,$2,$3,$4,0.44,$5) r`, [user, ref, BOOK, minutes, HASH])).r);
const status = (user = U) => one<{ out_on: boolean; out_minutes_left: string; out_chapter_left: boolean }>(`select * from free_chapter_status($1,$2)`, [user, HASH]);
const setWallet = (user: string, monthly: number, topup = 0, tier = "free") =>
  db.query(`insert into ink_balances (user_id, ink_balance, topup_ink, tier) values ($1,$2,$3,$4)
            on conflict (user_id) do update set ink_balance = $2, topup_ink = $3, tier = $4`, [user, monthly, topup, tier]);
const wallet = async (user = U) => {
  const r = await one<Record<string, string>>(`select ink_balance, topup_ink, lifetime_used from ink_balances where user_id=$1`, [user]);
  return { monthly: Number(r.ink_balance), topup: Number(r.topup_ink), used: Number(r.lifetime_used) };
};
const daily = (user = U) => one<{ out_allowed: boolean; out_scope: string | null; out_user_usd: string; out_site_usd: string }>(`select * from check_daily_spend($1)`, [user]);
const housed = async () => Number((await one<{ s: string }>(`select coalesce(sum(held+spent),0) s from free_chapter_steps where user_id=$1`, [U])).s);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid as 'select null::uuid' language sql;
    create table projects (id uuid primary key);
    create table deleted_account_emails (email_hash text primary key);
    create table stripe_events (id text primary key, status text, created_at timestamptz default now());
    create function update_updated_at() returns trigger as 'begin new.updated_at = now(); return new; end' language plpgsql;`);
  for (const m of ["004_ink_system", "006_tts_metering", "012_ink_reset_and_tts_gate", "017_ink_concurrency_and_pricing", "018_ink_reservations", "023_topups", "027_ink_meter_v2", "037_ink_caps"]) {
    if (m === "023_topups") await db.exec("drop function ensure_ink_balance(uuid, text[])");
    await db.exec(sql(`migrations/${m}.sql`));
  }
  await db.query(`insert into auth.users values ($1), ($2)`, [U, PAID]);
  await db.query(`insert into projects values ($1)`, [BOOK]);
  await setWallet(U, 10);
  await setWallet(PAID, 1500, 0, "premium");
}, 60_000);

describe("038: the first chapter is on us", () => {
  it("covers a 30-minute talk through one chapter and leaves the wallet alone", async () => {
    await migrate();
    await setWallet(U, 10, 200); // free Ink plus a bought pack
    expect(await audio("a", 30)).toBe(30);
    for (const ref of ["t:0", "t:1"]) { expect(await claim("read", ref)).toBe("yes"); await finish("read", ref, "done", 100); }
    for (const step of ["voice", "outline", "chapter"]) { expect(await claim(step, "x")).toBe("yes"); await finish(step, "x", "done"); }
    expect(await wallet()).toEqual({ monthly: 10, topup: 200, used: 0 });
    expect(await status()).toEqual({ out_on: true, out_minutes_left: "0", out_chapter_left: false });
    // Every bit of it is on record at its real cost.
    const u = await one<{ n: number; billed: string; real: string }>(`select count(*)::int n, sum(billed_ink) billed, sum(uncollected_ink) real from ink_usage where on_house`);
    expect(u.n).toBe(6);
    expect(Number(u.billed)).toBe(0);
    expect(Number(u.real)).toBeCloseTo(await housed(), 3);
    expect(Number(u.real)).toBeGreaterThan(13.2);
  });

  it("is once: a second chapter, second outline or a rewrite runs on Ink", async () => {
    await migrate();
    for (const step of ["outline", "chapter"]) {
      expect(await claim(step, "one")).toBe("yes");
      await finish(step, "one", "done");
      expect(await claim(step, "one")).toBe("no");
      expect(await claim(step, "two")).toBe("no");
    }
  });

  it("a second tab cannot take it twice", async () => {
    await migrate();
    expect(await claim("chapter", "one")).toBe("yes");
    expect(await claim("chapter", "one")).toBe("busy");
    expect(await claim("chapter", "two")).toBe("no");
    expect((await Promise.all(["a", "b", "c"].map((r) => claim("outline", r)))).filter((r) => r === "yes")).toHaveLength(1);
    // A late second report changes nothing.
    await finish("chapter", "one", "done");
    const before = await housed();
    await finish("chapter", "one", "unused");
    expect(await housed()).toBe(before);
    expect(await claim("chapter", "two")).toBe("no");
  });

  it("30 minutes is the most, over any number of recordings, and one recording counts once", async () => {
    await migrate();
    expect(await audio("a", 12)).toBe(12);
    expect(await audio("a", 12)).toBe(0);
    expect(await audio("b", 45)).toBe(18);
    expect(await audio("c", 5)).toBe(0);
    expect(await audio("d", -5)).toBe(0);
  });

  it("gives the try back when the vendor was never reached, and stops after two paid failures", async () => {
    await migrate();
    for (let i = 0; i < 4; i++) { expect(await claim("chapter", "one")).toBe("yes"); await finish("chapter", "one", "unused"); }
    expect(await housed()).toBe(0);
    expect(await claim("chapter", "one")).toBe("yes"); await finish("chapter", "one", "failed");
    // The other try may go to a different chapter.
    expect(await claim("chapter", "two")).toBe("yes"); await finish("chapter", "two", "failed");
    expect(await claim("chapter", "one")).toBe("no");
    expect((await status()).out_chapter_left).toBe(false);
  });

  it("a request that died is let go after six minutes, at its dearest", async () => {
    await migrate();
    expect(await claim("chapter", "one")).toBe("yes");
    await db.query(`update free_chapter_steps set running_since = now() - interval '7 minutes'`);
    expect(await claim("chapter", "one")).toBe("yes");
    expect(await housed()).toBe(48);
  });

  it("can never hold or spend more than the account ceiling, however it is retried", async () => {
    await migrate();
    await audio("a", 30);
    const top = { read: 39, voice: 29, outline: 160, chapter: 160 } as Record<string, number>; // about each hold in output tokens / 100
    let max = 0;
    for (let round = 0; round < 6; round++) {
      for (const [step, ref] of [["outline", "o" + round], ["chapter", "c" + round], ["voice", ""], ["read", "r" + round], ["read", "s" + round]]) {
        if ((await claim(step, ref)) === "yes") { max = Math.max(max, await housed()); if (round % 2) await finish(step, ref, "failed", step === "read" || step === "voice" ? 1900 : top[step] * 70); }
      }
      max = Math.max(max, await housed());
      await db.query(`update free_chapter_steps set running_since = now() - interval '7 minutes' where running_since is not null`);
    }
    expect(max).toBeGreaterThan(40);
    expect(max).toBeLessThanOrEqual(60);
  });

  it("the screens stop saying free once the account's money is used up", async () => {
    await migrate();
    await claim("outline", "o"); await finish("outline", "o", "failed", 29_000);
    expect((await status()).out_chapter_left).toBe(false);
    expect(await claim("chapter", "one")).toBe("no");
  });

  it("never opens for a plan, a returning deleted email, or an email it could not check", async () => {
    await migrate();
    expect(await claim("chapter", "one", PAID)).toBe("no");
    expect(await audio("a", 10, PAID)).toBe(0);
    await setWallet(PAID, 0, 0, "free"); // the plan or gifted month ran out
    expect(await claim("chapter", "one", PAID)).toBe("no");

    expect(await claim("chapter", "one", U, null)).toBe("no");
    expect(await one(`select 1 from free_chapters where user_id=$1`, [U])).toBeUndefined();
    await db.query(`insert into deleted_account_emails values ('h1')`);
    expect((await status()).out_on).toBe(false);
    expect(await claim("chapter", "one")).toBe("no");
  });

  it("someone who redeems a gift or subscribes halfway still finishes free", async () => {
    await migrate();
    await audio("a", 10);
    await setWallet(U, 1500, 10, "premium");
    expect(await claim("chapter", "one")).toBe("yes");
    await finish("chapter", "one", "done");
    expect(await wallet()).toEqual({ monthly: 1500, topup: 10, used: 0 });
  });

  it("stays out of the person's daily ceiling but counts in the site's", async () => {
    await migrate();
    await claim("outline", "o"); await finish("outline", "o", "done", 20_000); // $0.30
    const d = await daily();
    expect(d.out_allowed).toBe(true);
    expect(Number(d.out_user_usd)).toBe(0);
    expect(Number(d.out_site_usd)).toBeCloseTo(0.3, 2);
    await db.exec(`update ink_meter_settings set value = 0.2 where key = 'daily_usd_site'`);
    expect(await claim("chapter", "one")).toBe("no");
  });

  it("closes for the day at its own site ceiling, and at once with the switch", async () => {
    await migrate();
    await db.exec(`update ink_meter_settings set value = 0.2 where key = 'free_chapter_usd_site'`);
    await claim("outline", "o"); await finish("outline", "o", "done", 20_000);
    expect(await claim("chapter", "one")).toBe("no");
    expect(await status()).toMatchObject({ out_on: false, out_chapter_left: false }); // never "free" on screen, then charged
    await db.exec(`update ink_meter_settings set value = 15 where key = 'free_chapter_usd_site'`);
    expect(await claim("chapter", "one")).toBe("yes");
    await finish("chapter", "one", "unused");
    await db.exec(`update ink_meter_settings set value = 0 where key = 'free_chapter_on'`);
    expect(await claim("chapter", "one")).toBe("no");
    expect((await status()).out_on).toBe(false);
  });

  it("runs twice safely, keeps the browser out, and rolls back to 037", async () => {
    await migrate();
    await migrate();
    for (const role of ["anon", "authenticated"]) {
      expect((await one<{ r: boolean }>(`select has_function_privilege('${role}', 'claim_free_chapter_step(uuid,text,text,text[])', 'execute') r`)).r).toBe(false);
    }
    await claim("outline", "o"); await finish("outline", "o", "done", 20_000);
    await db.exec(sql("rollbacks/038_free_chapter_rollback.sql"));
    await expect(claim("chapter", "one")).rejects.toThrow(/does not exist/);
    expect(await one(`select 1 from ink_meter_settings where key like 'free_chapter%'`)).toBeUndefined();
    expect((await daily()).out_scope).toBe("user"); // 037's rule again: everything counts
    await migrate();
    expect(await claim("chapter", "one")).toBe("yes");
  });
});
