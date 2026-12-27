import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** The real Ink library talking to the real SQL: names, arguments and reply shapes. */

const h = vi.hoisted(() => ({ db: null as unknown as PGlite }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
    // What PostgREST does: call the function by argument name.
    rpc: async (name: string, args: Record<string, unknown>) => {
      const named = Object.keys(args).map((k, i) => k + " => $" + (i + 1)).join(", ");
      try {
        const r = await h.db.query<Record<string, unknown>>("select * from " + name + "(" + named + ")", Object.values(args));
        const scalar = r.fields.length === 1 && r.fields[0].name === name;
        return { data: scalar ? r.rows[0]?.[name] : r.rows, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
import { checkInk, recordFlatInkUsage, recordInkUsage, reserveInk, settleInkReservation } from "@/lib/ink";
import { claimFreeAnalysis, claimFreeQuote, finishFreeAnalysis, logUnbilledInk, releaseFreeQuote } from "@/lib/ink-caps";

const U = "11111111-1111-4111-8111-111111111111";
const P = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const Q = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const sql = (m: string) => readFileSync(path.resolve(__dirname, "../../../supabase/migrations", m + ".sql"), "utf8");

beforeAll(async () => {
  vi.stubEnv("INK_METER_V2", "true");
  h.db = new PGlite();
  await h.db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid as 'select null::uuid' language sql;
    create table projects (id uuid primary key);
    create table deleted_account_emails (email_hash text primary key);
    create table stripe_events (id text primary key);
    create function update_updated_at() returns trigger as 'begin new.updated_at = now(); return new; end' language plpgsql;`);
  for (const m of ["004_ink_system", "006_tts_metering", "012_ink_reset_and_tts_gate", "017_ink_concurrency_and_pricing", "018_ink_reservations", "023_topups", "027_ink_meter_v2", "037_ink_caps"]) {
    // 023 widens what this returns, which Postgres only allows after a drop.
    if (m === "023_topups") await h.db.exec("drop function ensure_ink_balance(uuid, text[])");
    await h.db.exec(sql(m));
  }
  await h.db.query("insert into auth.users values ($1)", [U]);
  await h.db.query("insert into projects values ($1), ($2)", [P, Q]);
}, 60_000);

const balance = async () => Number((await h.db.query<{ b: string }>("select ink_balance b from ink_balances where user_id = $1", [U])).rows[0].b);
const set = (n: number) => h.db.query("update ink_balances set ink_balance = $2 where user_id = $1", [U, n]);

describe("a new free account, start to finish", () => {
  it("gets one analysis and two quote searches", async () => {
    expect(await checkInk(U, "analyze")).toMatchObject({ allowed: true, balance: 10, tier: "free" });
    expect(await claimFreeAnalysis(U, P, "chunk", "t:0", "2026-12-01T00:00:00Z")).toBe("ok");
    const r = await reserveInk(U, "analyze");
    await settleInkReservation(r.reservationId!, P, "analyze", "fast", { input_tokens: 1000, output_tokens: 1000 });
    expect(await balance()).toBeCloseTo(9.388, 3);
    await finishFreeAnalysis(U, "chunk", "t:0", true);
    expect(await claimFreeAnalysis(U, P, "chunk", "t:0")).toBe("skip");
    await finishFreeAnalysis(U, "voice", "", true);
    expect(await claimFreeAnalysis(U, Q, "chunk", "x:0")).toBe("limit");

    expect([await claimFreeQuote(U), await claimFreeQuote(U), await claimFreeQuote(U)]).toEqual([true, true, false]);
    await releaseFreeQuote(U);
    expect(await claimFreeQuote(U)).toBe(true);
  });

  it("with 2 Ink and a 3 Ink run: takes the 2, then is done", async () => {
    await set(2);
    await recordInkUsage(U, P, "enrich", "quality", { input_tokens: 0, output_tokens: 2000 });
    expect(await balance()).toBe(0);
    expect((await checkInk(U, "enrich")).allowed).toBe(false);
    await set(1);
    await recordFlatInkUsage(U, P, "transcribe", "deepgram", 5);
    expect(await balance()).toBe(0);
  });

  it("stops at the daily ceiling even with Ink in the wallet", async () => {
    await set(10);
    expect((await checkInk(U, "enrich")).allowed).toBe(true);
    await logUnbilledInk(U, P, "analyze", "quality", { input_tokens: 0, output_tokens: 20_000 });
    expect(await balance()).toBe(10);
    expect(await checkInk(U, "enrich")).toMatchObject({ allowed: false, code: "daily_limit" });
    expect(await reserveInk(U, "enrich")).toMatchObject({ allowed: false, code: "daily_limit" });
  });
});
