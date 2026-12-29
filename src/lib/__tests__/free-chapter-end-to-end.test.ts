import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";

/** The real free-chapter library talking to the real 038: names, arguments, reply shapes. */

const h = vi.hoisted(() => ({ db: null as unknown as PGlite, email: "" as string | null, error: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: h.email ? { email: h.email } : null } }) } },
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
vi.mock("@/lib/logger", () => ({ logger: { error: h.error, warn: vi.fn() } }));
import { claimFreeStep, coverFreeAudio, coverOrReserve, finishFreeStep, fitsOnUs, freeChapterStatus, type RunCover } from "@/lib/free-chapter";
import { checkInk } from "@/lib/ink";

const P = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const sql = (m: string) => readFileSync(path.resolve(__dirname, "../../../supabase/migrations", m + ".sql"), "utf8");
const usage = (input_tokens: number, output_tokens: number) => ({ input_tokens, output_tokens });
const wallet = async (u: string) => Number((await h.db.query<{ b: string }>("select ink_balance + topup_ink b from ink_balances where user_id = $1", [u])).rows[0].b);
const rows = async (u: string) => (await h.db.query<{ operation: string; model: string; billed_ink: string | null; uncollected_ink: string; on_house: boolean }>(
  "select operation, model, billed_ink, uncollected_ink, on_house from ink_usage where user_id = $1 order by created_at", [u])).rows;
const outcome = async (u: string) => (await h.db.query<{ s: string }>("select sum(held + spent) s from free_chapter_steps where user_id = $1", [u])).rows[0].s;
let n = 0;
let U = "";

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
  for (const m of ["004_ink_system", "006_tts_metering", "012_ink_reset_and_tts_gate", "017_ink_concurrency_and_pricing", "018_ink_reservations", "023_topups", "027_ink_meter_v2", "037_ink_caps", "038_free_chapter"]) {
    if (m === "023_topups") await h.db.exec("drop function ensure_ink_balance(uuid, text[])");
    await h.db.exec(sql(m));
  }
  await h.db.query("insert into projects values ($1)", [P]);
}, 60_000);

beforeEach(async () => {
  h.error.mockReset();
  U = `11111111-1111-4111-8111-${String(++n).padStart(12, "0")}`;
  h.email = `new${n}@example.com`;
  await h.db.query("insert into auth.users values ($1)", [U]);
});

const onUs = async (step: "read" | "voice", ref: string, operation: "analyze" | "voice_profile") => {
  const c = await coverOrReserve(U, step, ref, "prompt", operation, "fast");
  expect(c).not.toBeInstanceOf(Response);
  return c as RunCover;
};

describe("free first chapter, library to database", () => {
  it("a 30-minute talk becomes a chapter with the wallet untouched", async () => {
    expect((await checkInk(U, "transcribe")).balance).toBe(10);
    expect(await freeChapterStatus(U)).toEqual({ on: true, minutesLeft: 30, chapterLeft: true });
    expect(await coverFreeAudio(U, "upload", P, 30, 0.44)).toBe(30);
    for (const ref of ["t:0", "t:1"]) { const c = await onUs("read", ref, "analyze"); expect(c.onUs).toBe(true); await c.settle(P, usage(6000, 2500)); }
    const v = await onUs("voice", "", "voice_profile");
    expect(v.onUs).toBe(true);
    await v.settle(P, usage(5000, 1000));
    expect(await claimFreeStep(U, "outline", P, "prompt")).toBe("yes");
    await finishFreeStep(U, "outline", P, "done", { projectId: P, operation: "outline", model: "quality", usage: usage(4000, 2500) });
    expect(await claimFreeStep(U, "chapter", "c1", "prompt")).toBe("yes");
    expect(await claimFreeStep(U, "chapter", "c1", "prompt")).toBe("busy");
    await finishFreeStep(U, "chapter", "c1", "done", { projectId: P, operation: "generate", model: "quality", usage: usage(12_000, 4000) });

    expect(await wallet(U)).toBe(10);
    expect(await freeChapterStatus(U)).toEqual({ on: true, minutesLeft: 0, chapterLeft: false });
    const log = await rows(U);
    expect(log.map((r) => r.operation)).toEqual(["transcribe", "analyze", "analyze", "voice_profile", "outline", "generate"]);
    expect(log.every((r) => r.on_house && Number(r.billed_ink) === 0)).toBe(true);
    // Read is priced at Haiku's rates, not Sonnet's.
    expect(Number(log[1].uncollected_ink)).toBeCloseTo((6000 * 1 + 2500 * 5) / 1e6 * 102, 3);
    expect(log.reduce((s, r) => s + Number(r.uncollected_ink), 0)).toBeCloseTo(Number(await outcome(U)), 2);
    expect(h.error).not.toHaveBeenCalled();
  });

  it("release gives the try back, unreadable logs it, and the wallet takes over after", async () => {
    await checkInk(U, "analyze");
    await (await onUs("voice", "", "voice_profile")).release();
    expect(await rows(U)).toEqual([]);
    await (await onUs("voice", "", "voice_profile")).unreadable(P, usage(1000, 2048));
    await (await onUs("voice", "", "voice_profile")).settle(P, usage(1000, 1000));
    const paid = await onUs("voice", "", "voice_profile");
    expect(paid.onUs).toBe(false);
    await paid.settle(P, usage(1000, 1000));
    expect(await wallet(U)).toBeLessThan(10);
    expect((await rows(U)).map((r) => r.on_house)).toEqual([true, true, false]);
    expect(h.error).not.toHaveBeenCalled();
  });

  it("an unreadable email is not covered", async () => {
    h.email = null;
    expect(await claimFreeStep(U, "chapter", "c1", "prompt")).toBe("no");
  });

  it("the longest covered run of each step fits what the database holds for it", async () => {
    const most = { read: [18_000, 4096, "haiku", 1], voice: [18_000, 2048, "haiku", 1], outline: [8_000, 8192, "sonnet", 2], chapter: [36_000, 8192, "sonnet", 1] } as const;
    for (const [step, [tokensIn, tokensOut, model, calls]] of Object.entries(most) as [keyof typeof most, (typeof most)[keyof typeof most]][]) {
      expect(fitsOnUs(step, "a".repeat(tokensIn * 3))).toBe(true);
      expect(fitsOnUs(step, "a".repeat(tokensIn * 3 + 1))).toBe(false);
      expect(fitsOnUs(step, "語".repeat(tokensIn + 1))).toBe(false);
      expect(await claimFreeStep(U, step, "size", "x")).toBe("yes");
      const held = Number((await h.db.query<{ held: string }>("select held from free_chapter_steps where user_id=$1 and step=$2", [U, step])).rows[0].held);
      const cost = Number((await h.db.query<{ c: string }>("select ink_cost_v2($1,$2,$3,0,0) c", [model, tokensIn * calls, tokensOut * calls])).rows[0].c);
      expect(cost, step).toBeLessThanOrEqual(held);
      await finishFreeStep(U, step, "size", "unused");
    }
    expect(await claimFreeStep(U, "chapter", "c1", "a".repeat(200_000))).toBe("no");
  });
});
