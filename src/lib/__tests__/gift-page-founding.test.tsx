/**
 * /gift renewal line (Kyle 2026-12-16, tg 16965): while Founding runs the page
 * promises the Founding price, qualified to "while seats last" because the
 * code never expires and the price is decided at redeem; with Founding off it
 * shows the plan's own price. The gift itself is $99 either way (Kyle tg 17551, from 2027-01-02).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.setConfig({ testTimeout: 30_000 });

const h = vi.hoisted(() => ({ offer: null as null | { price: number } }));

vi.mock("@/lib/founding", () => ({ foundingOfferForPage: () => Promise.resolve(h.offer) }));
vi.mock("@/components/gift/GiftBuyForm", () => ({ GiftBuyForm: ({ price }: { price: string }) => <div>buy {price}</div> }));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

afterEach(() => {
  vi.useRealTimers();
  h.offer = null;
  vi.resetModules();
});

describe("/gift renewal line", () => {
  it("Founding on: the $99 gift, and the Founding renewal only while seats last", async () => {
    h.offer = { price: 49 };
    const { default: GiftPage } = await import("@/app/gift/page");
    const t = text(renderToStaticMarkup(await GiftPage()));
    expect(t).toContain("$99, one time");
    expect(t).toContain("they can stop, carry on with the free plan, or keep Premium at the Founding price of $49/month if they redeemed while Founding seats last.");
    // The renewal stays Founding; the only $99 is the gift itself, with no promo label.
    expect(t).not.toContain("$99/month");
    expect(t).not.toMatch(/holiday special|regularly/i);
    expect(t).toContain("the gift becomes a $99 credit toward their next bill instead");
  });

  it("Founding off: the $99 gift, and the plan's own price after the month", async () => {
    const { default: GiftPage } = await import("@/app/gift/page");
    const t = text(renderToStaticMarkup(await GiftPage()));
    expect(t).toContain("$99, one time");
    expect(t).toContain("they can stop, carry on with the free plan, or keep Premium at $99/month.");
    expect(t).not.toContain("Founding");
  });
});

describe("/gift first screen and Christmas copy (Kyle 2026-12-22, tg 17283)", () => {
  const at = async (iso: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    const { default: GiftPage } = await import("@/app/gift/page");
    return text(renderToStaticMarkup(await GiftPage()));
  };

  it("price, terms and a buy link come before anything else, and the first price is the one-time one", async () => {
    h.offer = { price: 49 };
    const t = await at("2026-12-22T18:00:00Z");
    expect(t).toContain("Gift it - $99");
    expect(t).toContain("$99 once.");
    expect(t).not.toMatch(/Holiday price|regularly/);
    expect(t).toContain("Nothing is billed to them. Still in time for Christmas.");
    expect(t.indexOf("Gift it for $99")).toBeLessThan(t.indexOf("What you get the minute you pay"));
    expect(t.indexOf("$99 once")).toBeLessThan(t.indexOf("$49/month"));
    expect(t).not.toMatch(/Give it (for|-)/);
  });

  it("the Christmas words switch themselves off", async () => {
    const during = await at("2026-12-26T07:59:00Z"); // 11:59pm Pacific, Dec 25
    expect(during).toContain("A last-minute Christmas gift, no shipping");
    expect(during).toContain("Still in time for Christmas.");
    expect(during).not.toContain("Christmas morning"); // the morning has passed

    vi.resetModules();
    const after = await at("2026-12-26T08:00:00Z");
    expect(after).not.toContain("Christmas");
    expect(after).toContain("A gift for the family storyteller");
    expect(after).toContain("No shipping: the code and a printable card are yours the minute you pay.");
  });

  it("Christmas morning is offered only while the email can still be scheduled for it", async () => {
    expect(await at("2026-12-25T11:59:00Z")).toContain("schedule the email for Christmas morning");
  });
});
