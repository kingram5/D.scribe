import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/**
 * Runs migration 034 (gift codes) for real, in an embedded Postgres, on top of
 * a stub of the ink_balances columns it touches (001 + 023). Proves the claim,
 * the grant, the replay and the refund paths rather than trusting a mock.
 */

const STUB = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key);
create table ink_balances (
  user_id uuid primary key,
  tier text not null default 'free',
  ink_balance numeric not null default 10,
  topup_ink numeric not null default 0,
  topup_tts_chars int not null default 0,
  stripe_subscription_id text
);
`;

const MIGRATION = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/034_gift_codes.sql"), "utf8");
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

let db: PGlite;

async function gift(code: string, status: string, pi: string | null = null) {
  await db.query(
    `insert into gift_codes (code, status, stripe_payment_intent, grant_ink, grant_tts_chars) values ($1, $2, $3, 1500, 60000)`,
    [code, status, pi],
  );
}

async function redeem(code: string, user: string) {
  const r = await db.query<{ out_outcome: string; out_ink: string; out_tts_chars: number }>(
    `select * from redeem_gift_code($1, $2)`,
    [code, user],
  );
  return r.rows[0];
}

async function clawback(pi: string) {
  const r = await db.query<{ clawback_gift_payment: string }>(`select clawback_gift_payment($1)`, [pi]);
  return r.rows[0].clawback_gift_payment;
}

async function wallet(user: string) {
  const r = await db.query<{ tier: string; ink_balance: string; topup_ink: string; topup_tts_chars: number; stripe_subscription_id: string | null }>(
    `select tier, ink_balance, topup_ink, topup_tts_chars, stripe_subscription_id from ink_balances where user_id = $1`,
    [user],
  );
  const w = r.rows[0];
  return { tier: w.tier, ink_balance: Number(w.ink_balance), topup_ink: Number(w.topup_ink), topup_tts_chars: Number(w.topup_tts_chars), sub: w.stripe_subscription_id };
}

async function status(code: string) {
  const r = await db.query<{ status: string; redeemed_by: string | null }>(`select status, redeemed_by from gift_codes where code = $1`, [code]);
  return r.rows[0];
}

beforeEach(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(`insert into auth.users values ('${ALICE}'), ('${BOB}');`);
  await db.exec(`insert into ink_balances (user_id) values ('${ALICE}');`);
  await db.exec(`insert into ink_balances (user_id, tier, ink_balance, topup_ink, stripe_subscription_id) values ('${BOB}', 'premium', 1500, 7, 'sub_bob');`);
  await db.exec(MIGRATION);
});

describe("migration 034 applies cleanly", () => {
  it("re-runs without error (every statement guarded)", async () => {
    await db.exec(MIGRATION);
    const r = await db.query<{ n: number }>(`select count(*)::int as n from gift_codes`);
    expect(r.rows[0].n).toBe(0);
  });

  it("rejects a code that isn't 12 Crockford characters", async () => {
    await expect(gift("ABCD1234EFG", "paid")).rejects.toThrow();
    await expect(gift("ABCD1234EFGU", "paid")).rejects.toThrow();
    await expect(gift("abcd1234efgh", "paid")).rejects.toThrow();
  });
});

describe("redeem_gift_code", () => {
  it("a pending (unpaid) code grants nothing", async () => {
    await gift("AAAA1111BBBB", "pending");
    expect((await redeem("AAAA1111BBBB", ALICE)).out_outcome).toBe("unpaid");
    expect(await wallet(ALICE)).toMatchObject({ topup_ink: 0, topup_tts_chars: 0 });
    expect((await status("AAAA1111BBBB")).status).toBe("pending");
  });

  it("a paid code redeems once, into the extra buckets only", async () => {
    await gift("AAAA1111BBBB", "paid");
    const r = await redeem("AAAA1111BBBB", ALICE);
    expect(r.out_outcome).toBe("redeemed");
    expect(Number(r.out_ink)).toBe(1500);
    expect(r.out_tts_chars).toBe(60000);
    expect(await wallet(ALICE)).toEqual({ tier: "free", ink_balance: 10, topup_ink: 1500, topup_tts_chars: 60000, sub: null });
    expect(await status("AAAA1111BBBB")).toEqual({ status: "redeemed", redeemed_by: ALICE });
  });

  it("the same user again gets already_yours with no second grant; anyone else gets used", async () => {
    await gift("AAAA1111BBBB", "paid");
    await redeem("AAAA1111BBBB", ALICE);
    expect((await redeem("AAAA1111BBBB", ALICE)).out_outcome).toBe("already_yours");
    expect((await redeem("AAAA1111BBBB", BOB)).out_outcome).toBe("used");
    expect((await wallet(ALICE)).topup_ink).toBe(1500);
    expect((await wallet(BOB)).topup_ink).toBe(7);
  });

  it("stacks on a paying subscriber without touching their plan", async () => {
    await gift("AAAA1111BBBB", "paid");
    await redeem("AAAA1111BBBB", BOB);
    expect(await wallet(BOB)).toEqual({ tier: "premium", ink_balance: 1500, topup_ink: 1507, topup_tts_chars: 60000, sub: "sub_bob" });
  });

  it("unknown, voided and clawed-back codes grant nothing", async () => {
    await gift("AAAA1111BBBB", "void");
    await gift("CCCC2222DDDD", "clawed_back");
    expect((await redeem("ZZZZ9999ZZZZ", ALICE)).out_outcome).toBe("not_found");
    expect((await redeem("AAAA1111BBBB", ALICE)).out_outcome).toBe("void");
    expect((await redeem("CCCC2222DDDD", ALICE)).out_outcome).toBe("void");
    expect((await wallet(ALICE)).topup_ink).toBe(0);
  });

  it("refuses (and changes nothing) when the redeemer has no wallet row yet", async () => {
    await gift("AAAA1111BBBB", "paid");
    const nobody = "33333333-3333-4333-8333-333333333333";
    await expect(redeem("AAAA1111BBBB", nobody)).rejects.toThrow(/Ink balance not initialized/);
    expect((await status("AAAA1111BBBB")).status).toBe("paid");
  });
});

describe("clawback_gift_payment", () => {
  it("a refund before redemption voids the code, and the code then grants nothing", async () => {
    await gift("AAAA1111BBBB", "paid", "pi_1");
    expect(await clawback("pi_1")).toBe("voided");
    expect((await status("AAAA1111BBBB")).status).toBe("void");
    expect((await redeem("AAAA1111BBBB", ALICE)).out_outcome).toBe("void");
  });

  it("a refund after redemption takes the grant back, floored at 0", async () => {
    await gift("AAAA1111BBBB", "paid", "pi_1");
    await redeem("AAAA1111BBBB", ALICE);
    await db.exec(`update ink_balances set topup_ink = 200, topup_tts_chars = 100 where user_id = '${ALICE}'`); // spent most of it
    expect(await clawback("pi_1")).toBe("clawed_back");
    expect(await wallet(ALICE)).toMatchObject({ tier: "free", ink_balance: 10, topup_ink: 0, topup_tts_chars: 0 });
    expect((await status("AAAA1111BBBB")).status).toBe("clawed_back");
  });

  it("takes back only the gift from a subscriber who had extra Ink of their own", async () => {
    await gift("AAAA1111BBBB", "paid", "pi_1");
    await redeem("AAAA1111BBBB", BOB);
    expect(await clawback("pi_1")).toBe("clawed_back");
    expect(await wallet(BOB)).toEqual({ tier: "premium", ink_balance: 1500, topup_ink: 7, topup_tts_chars: 0, sub: "sub_bob" });
  });

  it("a repeat refund event and an unknown payment change nothing", async () => {
    await gift("AAAA1111BBBB", "paid", "pi_1");
    await redeem("AAAA1111BBBB", ALICE);
    await clawback("pi_1");
    expect(await clawback("pi_1")).toBe("already");
    expect(await clawback("pi_other")).toBe("none");
    expect((await wallet(ALICE)).topup_ink).toBe(0);
  });
});
