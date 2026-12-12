import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/**
 * Runs migration 034 (gift codes) for real, in an embedded Postgres. Proves the
 * claim, the finish, the hand-back, the replay and the refund paths rather
 * than trusting a mock. Premium itself comes from Stripe (src/lib/gift-redeem.ts),
 * so the migration never touches ink_balances; the stub only has to provide
 * the roles and the auth.users reference.
 */

const STUB = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key);
`;

const MIGRATION = readFileSync(path.resolve(__dirname, "../../../supabase/migrations/034_gift_codes.sql"), "utf8");
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const UNTIL = "2027-01-11T12:00:00.000Z";

let db: PGlite;

async function gift(code: string, status: string, pi: string | null = null) {
  const r = await db.query<{ id: string }>(
    `insert into gift_codes (code, status, stripe_payment_intent, amount_cents) values ($1, $2, $3, 9900) returning id`,
    [code, status, pi],
  );
  return r.rows[0].id;
}

type Claim = { out_outcome: string; out_gift_id: string | null; out_grant_days: number; out_amount_cents: number; out_premium_until: Date | null; out_kind: string | null };

async function claim(code: string, user: string) {
  const r = await db.query<Claim>(`select * from claim_gift_code($1, $2)`, [code, user]);
  return r.rows[0];
}

async function finish(id: string, user: string, kind = "trial", sub: string | null = "sub_1", txn: string | null = null, until: string | null = UNTIL) {
  const r = await db.query<{ finish_gift_redeem: boolean }>(`select finish_gift_redeem($1, $2, $3, $4, $5, $6)`, [id, user, kind, sub, txn, until]);
  return r.rows[0].finish_gift_redeem;
}

async function release(id: string, user: string) {
  const r = await db.query<{ release_gift_claim: boolean }>(`select release_gift_claim($1, $2)`, [id, user]);
  return r.rows[0].release_gift_claim;
}

async function clawback(pi: string) {
  const r = await db.query<{ out_outcome: string; out_user_id: string | null; out_kind: string | null; out_subscription_id: string | null }>(
    `select * from clawback_gift_payment($1)`,
    [pi],
  );
  return r.rows[0];
}

async function row(code: string) {
  const r = await db.query<{ status: string; redeemed_by: string | null; redeemed_kind: string | null; stripe_subscription_id: string | null; premium_until: Date | null; refunded_at: Date | null }>(
    `select status, redeemed_by, redeemed_kind, stripe_subscription_id, premium_until, refunded_at from gift_codes where code = $1`,
    [code],
  );
  return r.rows[0];
}

beforeEach(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.query(`insert into auth.users (id) values ($1), ($2)`, [ALICE, BOB]);
  await db.exec(MIGRATION);
});

describe("migration 034 in a real Postgres", () => {
  it("re-runs cleanly (every statement is guarded)", async () => {
    await db.exec(MIGRATION);
    await gift("7KQ2M9XHTR4C", "paid");
    expect((await claim("7KQ2M9XHTR4C", ALICE)).out_outcome).toBe("claimed");
  });

  it("refuses a malformed code and an unknown status", async () => {
    await expect(gift("7kq2-m9xh-tr4c", "paid")).rejects.toThrow();
    await expect(gift("7KQ2M9XHTR4C", "clawed_back")).rejects.toThrow();
  });

  it("an unpaid code can't be claimed", async () => {
    await gift("7KQ2M9XHTR4C", "pending");
    expect((await claim("7KQ2M9XHTR4C", ALICE)).out_outcome).toBe("unpaid");
    expect((await row("7KQ2M9XHTR4C")).status).toBe("pending");
  });

  it("claims a paid code for one user and hands back its days and price", async () => {
    await gift("7KQ2M9XHTR4C", "paid");
    const c = await claim("7KQ2M9XHTR4C", ALICE);
    expect(c.out_outcome).toBe("claimed");
    expect(c.out_grant_days).toBe(30);
    expect(c.out_amount_cents).toBe(9900);
    const r = await row("7KQ2M9XHTR4C");
    expect(r.status).toBe("claimed");
    expect(r.redeemed_by).toBe(ALICE);
  });

  it("the same user may claim again (a retry resumes); anyone else is refused", async () => {
    await gift("7KQ2M9XHTR4C", "paid");
    const first = await claim("7KQ2M9XHTR4C", ALICE);
    const again = await claim("7KQ2M9XHTR4C", ALICE);
    expect(again.out_outcome).toBe("claimed");
    expect(again.out_gift_id).toBe(first.out_gift_id);
    expect((await claim("7KQ2M9XHTR4C", BOB)).out_outcome).toBe("used");
  });

  it("finishing records how it landed; then it's already_yours for the owner and used for anyone else", async () => {
    const id = await gift("7KQ2M9XHTR4C", "paid");
    await claim("7KQ2M9XHTR4C", ALICE);
    expect(await finish(id, ALICE)).toBe(true);
    const r = await row("7KQ2M9XHTR4C");
    expect(r.status).toBe("redeemed");
    expect(r.redeemed_kind).toBe("trial");
    expect(r.stripe_subscription_id).toBe("sub_1");
    expect(new Date(r.premium_until as Date).toISOString()).toBe(UNTIL);

    const mine = await claim("7KQ2M9XHTR4C", ALICE);
    expect(mine.out_outcome).toBe("already_yours");
    expect(mine.out_kind).toBe("trial");
    expect(new Date(mine.out_premium_until as Date).toISOString()).toBe(UNTIL);
    expect((await claim("7KQ2M9XHTR4C", BOB)).out_outcome).toBe("used");
  });

  it("only the claiming user can finish or release, and only from claimed", async () => {
    const id = await gift("7KQ2M9XHTR4C", "paid");
    expect(await finish(id, ALICE)).toBe(false); // not claimed yet
    await claim("7KQ2M9XHTR4C", ALICE);
    expect(await finish(id, BOB)).toBe(false);
    expect(await release(id, BOB)).toBe(false);
    expect((await row("7KQ2M9XHTR4C")).status).toBe("claimed");
    expect(await finish(id, ALICE, "credit", "sub_9", "cbtxn_1", null)).toBe(true);
    expect(await release(id, ALICE)).toBe(false); // a redeemed code is never handed back
    expect((await row("7KQ2M9XHTR4C")).status).toBe("redeemed");
  });

  it("a released claim goes back to paid and anyone can redeem it", async () => {
    const id = await gift("7KQ2M9XHTR4C", "paid");
    await claim("7KQ2M9XHTR4C", ALICE);
    expect(await release(id, ALICE)).toBe(true);
    const r = await row("7KQ2M9XHTR4C");
    expect(r.status).toBe("paid");
    expect(r.redeemed_by).toBeNull();
    expect((await claim("7KQ2M9XHTR4C", BOB)).out_outcome).toBe("claimed");
  });

  it("not_found and void codes", async () => {
    expect((await claim("ZZZZZZZZZZZZ", ALICE)).out_outcome).toBe("not_found");
    await gift("7KQ2M9XHTR4C", "void");
    expect((await claim("7KQ2M9XHTR4C", ALICE)).out_outcome).toBe("void");
  });

  it("refund before redemption voids the code", async () => {
    await gift("7KQ2M9XHTR4C", "paid", "pi_1");
    expect((await clawback("pi_1")).out_outcome).toBe("voided");
    expect((await row("7KQ2M9XHTR4C")).status).toBe("void");
    expect((await claim("7KQ2M9XHTR4C", ALICE)).out_outcome).toBe("void");
  });

  it("refund after redemption hands the server the redeemer, kind and subscription", async () => {
    const id = await gift("7KQ2M9XHTR4C", "paid", "pi_1");
    await claim("7KQ2M9XHTR4C", ALICE);
    await finish(id, ALICE, "trial", "sub_42");
    const r = await clawback("pi_1");
    expect(r.out_outcome).toBe("refunded_used");
    expect(r.out_user_id).toBe(ALICE);
    expect(r.out_kind).toBe("trial");
    expect(r.out_subscription_id).toBe("sub_42");
    const after = await row("7KQ2M9XHTR4C");
    expect(after.status).toBe("refunded_used");
    expect(after.refunded_at).not.toBeNull();
    expect((await claim("7KQ2M9XHTR4C", BOB)).out_outcome).toBe("void");
  });

  it("refund mid-claim is caught too", async () => {
    await gift("7KQ2M9XHTR4C", "paid", "pi_1");
    await claim("7KQ2M9XHTR4C", ALICE);
    const r = await clawback("pi_1");
    expect(r.out_outcome).toBe("refunded_used");
    expect(r.out_kind).toBeNull();
  });

  it("a repeat refund is 'already' and an unknown payment is 'none'", async () => {
    await gift("7KQ2M9XHTR4C", "paid", "pi_1");
    await clawback("pi_1");
    expect((await clawback("pi_1")).out_outcome).toBe("already");
    expect((await clawback("pi_nope")).out_outcome).toBe("none");
  });
});
