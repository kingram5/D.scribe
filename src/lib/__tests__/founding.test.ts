import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
vi.mock("@/lib/stripe", () => ({ stripe: { promotionCodes: { list: (...a: unknown[]) => list(...a) } } }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import {
  FOUNDING_COUNTDOWN_DAILY_DROP,
  FOUNDING_COUNTDOWN_DEFAULT_START,
  FOUNDING_MONTHLY,
  centralDateString,
  countdownDroppedSeats,
  foundingOn,
  foundingStatus,
  resetFoundingCache,
  seatsFrom,
} from "@/lib/founding";
import { foundingSeatsLine } from "@/components/pricing/FoundingBanner";

const promo = (
  over: Partial<{
    id: string;
    active: boolean;
    max_redemptions: number | null;
    times_redeemed: number;
    metadata: Record<string, string>;
  }> = {},
) => ({
  id: "promo_123",
  active: true,
  max_redemptions: 100,
  times_redeemed: 37,
  ...over,
});

describe("Founding 100", () => {
  beforeEach(() => {
    resetFoundingCache();
    list.mockReset();
    process.env.FOUNDING_OFFER = "true";
    process.env.STRIPE_FOUNDING_PROMO_CODE = "FOUNDING100";
    process.env.FOUNDING_COUNTDOWN_START = "off";
    delete process.env.FOUNDING_COUNTDOWN_PER_NIGHT;
  });
  afterEach(() => {
    delete process.env.FOUNDING_OFFER;
    delete process.env.STRIPE_FOUNDING_PROMO_CODE;
    delete process.env.FOUNDING_COUNTDOWN_START;
    delete process.env.FOUNDING_COUNTDOWN_PER_NIGHT;
  });

  it("is $99 minus the $50-off coupon", () => {
    expect(FOUNDING_MONTHLY).toBe(49);
  });

  it("is off unless the flag says exactly true", async () => {
    process.env.FOUNDING_OFFER = "yes";
    expect(foundingOn()).toBe(false);
    expect(await foundingStatus()).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it("is off with no code set, without calling Stripe", async () => {
    process.env.STRIPE_FOUNDING_PROMO_CODE = "  ";
    expect(await foundingStatus()).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it("reads seats left from the capped promotion code", async () => {
    list.mockResolvedValue({ data: [promo()] });
    expect(await foundingStatus()).toEqual({ promoId: "promo_123", total: 100, remaining: 63 });
    expect(list).toHaveBeenCalledWith({ code: "FOUNDING100", active: true, limit: 1 });
  });

  it("treats a missing, inactive or uncapped code as no offer", async () => {
    list.mockResolvedValue({ data: [] });
    expect(await foundingStatus()).toBeNull();
    expect(seatsFrom(promo({ active: false }))).toBeNull();
    expect(seatsFrom(promo({ max_redemptions: null }))).toBeNull();
  });

  it("never reports fewer than zero seats", () => {
    expect(seatsFrom(promo({ times_redeemed: 104 }))?.remaining).toBe(0);
  });

  it("hides the offer when Stripe fails", async () => {
    list.mockRejectedValue(new Error("stripe down"));
    expect(await foundingStatus()).toBeNull();
  });

  it("caches for a minute, then reads Stripe again", async () => {
    list.mockResolvedValue({ data: [promo()] });
    await foundingStatus(1_000);
    await foundingStatus(30_000);
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValue({ data: [promo({ times_redeemed: 38 })] });
    expect((await foundingStatus(62_000))?.remaining).toBe(62);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("banner seat line reads naturally", () => {
    expect(foundingSeatsLine({ remaining: 63, total: 100 })).toBe("63 seats left of 100");
    expect(foundingSeatsLine({ remaining: 1, total: 100 })).toBe("1 seat left of 100");
  });

  describe("nightly CST countdown timer", () => {
    const cst = (iso: string) => Date.parse(iso);

    it("defaults to start date 2026-11-30 and 3 seats dropped per night", () => {
      delete process.env.FOUNDING_COUNTDOWN_START;
      expect(FOUNDING_COUNTDOWN_DEFAULT_START).toBe("2026-11-30");
      expect(FOUNDING_COUNTDOWN_DAILY_DROP).toBe(3);

      const p = promo({ times_redeemed: 0 });
      // On 2026-11-30 (start date) up to 23:59:59 CST: 0 dropped
      expect(seatsFrom(p, cst("2026-12-01T05:59:59.999Z"))?.remaining).toBe(100);
      // First midnight CST after 2026-11-30 (2026-12-01 00:00:00 CST): -3
      expect(seatsFrom(p, cst("2026-12-01T06:00:00.000Z"))?.remaining).toBe(97);
      // Second midnight CST (2026-12-02 00:00:00 CST): -6
      expect(seatsFrom(p, cst("2026-12-02T06:00:00.000Z"))?.remaining).toBe(94);
    });

    it("resolves calendar dates in US Central time around midnight CST and CDT", () => {
      // CST (UTC-6): midnight on 2026-11-30 is 2026-11-30T06:00:00Z
      expect(centralDateString(cst("2026-11-30T05:59:59.999Z"))).toBe("2026-11-29");
      expect(centralDateString(cst("2026-11-30T06:00:00.000Z"))).toBe("2026-11-30");
      // CDT (UTC-5): midnight on 2026-07-02 is 2026-07-02T05:00:00Z
      expect(centralDateString(cst("2026-07-02T04:59:59.999Z"))).toBe("2026-07-01");
      expect(centralDateString(cst("2026-07-02T05:00:00.000Z"))).toBe("2026-07-02");
      expect(centralDateString(Number.NaN)).toBe("");
    });

    it("drops by 3 right at midnight CST each night, and 0 before the first midnight", () => {
      const start = "2026-11-29";
      expect(countdownDroppedSeats(start, cst("2026-11-28T18:00:00Z"))).toBe(0);
      expect(countdownDroppedSeats(start, cst("2026-11-29T06:00:00Z"))).toBe(0);
      expect(countdownDroppedSeats(start, cst("2026-11-30T05:59:59.999Z"))).toBe(0);
      expect(countdownDroppedSeats(start, cst("2026-11-30T06:00:00.000Z"))).toBe(3);
      expect(countdownDroppedSeats(start, cst("2026-12-01T05:59:59.999Z"))).toBe(3);
      expect(countdownDroppedSeats(start, cst("2026-12-01T06:00:00.000Z"))).toBe(6);
      // Year rollover: 2026-11-29 -> 2027-01-01 is 33 nights
      expect(countdownDroppedSeats(start, cst("2027-01-01T06:00:00.000Z"))).toBe(99);
    });

    it("counts exact midnights across DST spring-forward and fall-back days", () => {
      // Spring-forward: 2027-03-14 is a 23-hour day in America/Chicago
      expect(countdownDroppedSeats("2027-03-13", cst("2027-03-14T06:00:00Z"))).toBe(3);
      expect(countdownDroppedSeats("2027-03-13", cst("2027-03-15T05:00:00Z"))).toBe(6);
      // Fall-back: 2026-11-01 is a 25-hour day in America/Chicago
      expect(countdownDroppedSeats("2026-10-31", cst("2026-11-01T05:00:00Z"))).toBe(3);
      expect(countdownDroppedSeats("2026-10-31", cst("2026-11-02T06:00:00Z"))).toBe(6);
    });

    it("ignores missing or malformed start dates", () => {
      const now = cst("2026-12-10T12:00:00Z");
      for (const bad of [null, undefined, "", "  ", "off", "2026-02-30", "2026-13-01", "11/29/2026", "2026-11-29T00:00:00Z"]) {
        expect(countdownDroppedSeats(bad, now)).toBe(0);
      }
    });

    it("subtracts the nightly countdown from seatsFrom alongside real Stripe redemptions", () => {
      process.env.FOUNDING_COUNTDOWN_START = "2026-11-29";
      const p = promo({ times_redeemed: 5 });
      expect(seatsFrom(p, cst("2026-11-30T05:59:59Z"))?.remaining).toBe(95);
      expect(seatsFrom(p, cst("2026-11-30T06:00:00Z"))?.remaining).toBe(92);
      expect(seatsFrom(p, cst("2026-12-01T06:00:00Z"))?.remaining).toBe(89);
      // Never goes below zero
      expect(seatsFrom(p, cst("2027-01-10T06:00:00Z"))?.remaining).toBe(0);
    });

    it("supports Stripe promo metadata countdown_start and overrides env without redeploy", () => {
      const now = cst("2026-12-02T06:00:00Z"); // 3 nights after 2026-11-29
      expect(seatsFrom(promo({ times_redeemed: 0, metadata: { countdown_start: "2026-11-29" } }), now)?.remaining).toBe(91);

      process.env.FOUNDING_COUNTDOWN_START = "2026-11-29";
      expect(seatsFrom(promo({ times_redeemed: 0, metadata: { countdown_start: "off" } }), now)?.remaining).toBe(100);
      expect(seatsFrom(promo({ times_redeemed: 0, metadata: { countdown_start: "2026-12-01" } }), now)?.remaining).toBe(97);
    });

    it("honors optional per-night step overrides and ignores invalid values", () => {
      process.env.FOUNDING_COUNTDOWN_START = "2026-11-29";
      const now = cst("2026-12-01T06:00:00Z"); // 2 nights

      process.env.FOUNDING_COUNTDOWN_PER_NIGHT = "0";
      expect(seatsFrom(promo({ times_redeemed: 10 }), now)?.remaining).toBe(90);

      process.env.FOUNDING_COUNTDOWN_PER_NIGHT = "5";
      expect(seatsFrom(promo({ times_redeemed: 10 }), now)?.remaining).toBe(80);

      // Metadata overrides env
      expect(seatsFrom(promo({ times_redeemed: 10, metadata: { countdown_per_night: "2" } }), now)?.remaining).toBe(86);

      // Invalid value falls back to default 3
      process.env.FOUNDING_COUNTDOWN_PER_NIGHT = "-2";
      expect(seatsFrom(promo({ times_redeemed: 10 }), now)?.remaining).toBe(84);
    });

    it("rolls over foundingStatus immediately at midnight CST even inside the 60 s cache window", async () => {
      process.env.FOUNDING_COUNTDOWN_START = "2026-11-29";
      list.mockResolvedValue({ data: [promo({ times_redeemed: 10 })] });

      const beforeMidnight = cst("2026-11-30T05:59:55Z");
      const afterMidnight = cst("2026-11-30T06:00:05Z"); // 10 s later

      expect((await foundingStatus(beforeMidnight))?.remaining).toBe(90);
      expect((await foundingStatus(afterMidnight))?.remaining).toBe(87);
      expect(list).toHaveBeenCalledTimes(2);
    });
  });
});
