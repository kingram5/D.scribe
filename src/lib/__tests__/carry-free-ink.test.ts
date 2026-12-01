/**
 * Carry leftover free-trial Ink into a new subscription (Kyle 2026-12-01).
 * A tiny in-memory fake of the Supabase query builder: select().eq().maybeSingle()
 * and update().eq()...select(), with the update applying only when every eq matches.
 */
import { describe, expect, it } from "vitest";
import { FREE_TRIAL_INK, carryFreeInk, freeInkCarry } from "@/lib/carry-free-ink";

type Row = { user_id: string; tier: string; ink_balance: string; topup_ink: string };

function fakeDb(rows: Row[], opts: { failSelect?: boolean; throwOnUpdate?: boolean } = {}) {
  const db = { rows };
  const client = {
    from(_table: string) {
      return {
        select(_cols: string) {
          const filters: [string, unknown][] = [];
          const q = {
            eq(col: string, val: unknown) { filters.push([col, val]); return q; },
            async maybeSingle() {
              if (opts.failSelect) return { data: null, error: { message: "boom" } };
              const r = db.rows.find((x) => filters.every(([c, v]) => (x as Record<string, unknown>)[c] === v));
              return { data: r ? { ...r } : null, error: null };
            },
          };
          return q;
        },
        update(patch: Record<string, unknown>) {
          if (opts.throwOnUpdate) throw new Error("update blew up");
          const filters: [string, unknown][] = [];
          const q = {
            eq(col: string, val: unknown) { filters.push([col, val]); return q; },
            async select(_cols: string) {
              const hit = db.rows.filter((x) => filters.every(([c, v]) => String((x as Record<string, unknown>)[c]) === String(v)));
              for (const r of hit) Object.assign(r, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, String(v)])));
              return { data: hit.map((r) => ({ user_id: r.user_id })), error: null };
            },
          };
          return q;
        },
      };
    },
  };
  return { db, client };
}

describe("freeInkCarry", () => {
  it("carries unspent trial Ink for a free-tier row, capped at the trial grant", () => {
    expect(freeInkCarry({ tier: "free", ink_balance: "10.0000" })).toBe(10);
    expect(freeInkCarry({ tier: "free", ink_balance: 7.5 })).toBe(7.5);
    expect(freeInkCarry({ tier: "free", ink_balance: 999 })).toBe(FREE_TRIAL_INK);
  });
  it("carries nothing for paid tiers, spent or negative balances, or missing rows", () => {
    expect(freeInkCarry({ tier: "premium", ink_balance: 10 })).toBe(0);
    expect(freeInkCarry({ tier: "starter", ink_balance: 10 })).toBe(0);
    expect(freeInkCarry({ tier: "free", ink_balance: 0 })).toBe(0);
    expect(freeInkCarry({ tier: "free", ink_balance: -3 })).toBe(0);
    expect(freeInkCarry({ tier: "free", ink_balance: "abc" })).toBe(0);
    expect(freeInkCarry(null)).toBe(0);
  });
});

describe("carryFreeInk", () => {
  it("moves 10 unspent trial Ink to topup_ink and zeroes ink_balance (then the plan upsert sets 1,500)", async () => {
    const { db, client } = fakeDb([{ user_id: "u1", tier: "free", ink_balance: "10.0000", topup_ink: "0" }]);
    await expect(carryFreeInk(client, "u1")).resolves.toBe(10);
    expect(db.rows[0].topup_ink).toBe("10");
    expect(db.rows[0].ink_balance).toBe("0");
  });

  it("adds on top of refill Ink the user already bought", async () => {
    const { db, client } = fakeDb([{ user_id: "u1", tier: "free", ink_balance: "4", topup_ink: "200" }]);
    await expect(carryFreeInk(client, "u1")).resolves.toBe(4);
    expect(db.rows[0].topup_ink).toBe("204");
  });

  it("carries once: a second activation (another webhook) finds nothing to carry", async () => {
    const { db, client } = fakeDb([{ user_id: "u1", tier: "free", ink_balance: "10", topup_ink: "0" }]);
    await carryFreeInk(client, "u1");
    await expect(carryFreeInk(client, "u1")).resolves.toBe(0);
    expect(db.rows[0].topup_ink).toBe("10");
  });

  it("compare-and-set: if the row changed after it was read, nothing is written", async () => {
    const { db, client } = fakeDb([{ user_id: "u1", tier: "free", ink_balance: "10", topup_ink: "0" }]);
    const realFrom = client.from.bind(client);
    let reads = 0;
    const racing = {
      from(t: string) {
        const api = realFrom(t);
        return {
          ...api,
          select(c: string) {
            const q = api.select(c);
            const orig = q.maybeSingle;
            q.maybeSingle = async () => {
              const r = await orig();
              reads++;
              db.rows[0].ink_balance = "3"; // another request spent Ink between the read and the write
              return r;
            };
            return q;
          },
        };
      },
    };
    await expect(carryFreeInk(racing, "u1")).resolves.toBe(0);
    expect(reads).toBe(1);
    expect(db.rows[0].topup_ink).toBe("0");
  });

  it("does nothing for a paid row (plan change) and never throws on errors", async () => {
    const paid = fakeDb([{ user_id: "u1", tier: "starter", ink_balance: "10", topup_ink: "0" }]);
    await expect(carryFreeInk(paid.client, "u1")).resolves.toBe(0);
    expect(paid.db.rows[0].topup_ink).toBe("0");
    await expect(carryFreeInk(fakeDb([], { failSelect: true }).client, "u1")).resolves.toBe(0);
    await expect(carryFreeInk(fakeDb([{ user_id: "u1", tier: "free", ink_balance: "10", topup_ink: "0" }], { throwOnUpdate: true }).client, "u1")).resolves.toBe(0);
    await expect(carryFreeInk(fakeDb([]).client, "missing")).resolves.toBe(0);
  });
});
