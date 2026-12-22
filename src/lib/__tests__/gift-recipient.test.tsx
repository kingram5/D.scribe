/**
 * What a gift recipient reads and taps (Kyle 2026-12-22, tg 17283, rank 13):
 * plain words, one "Open your gift" tap, and a claim that finishes by itself
 * only on the way back from sign-in.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.setConfig({ testTimeout: 30_000 });

const h = vi.hoisted(() => ({ user: null as null | { email: string }, form: vi.fn(), next: "" }));

vi.mock("@/lib/auth", () => ({ getUser: () => Promise.resolve(h.user) }));
vi.mock("@/lib/supabase", () => ({ createBrowserClient: () => ({}), isAuthConfigured: () => true }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(h.next ? { next: h.next } : {}) }));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

afterEach(() => {
  h.user = null;
  h.next = "";
  vi.doUnmock("@/components/gift/RedeemForm");
  vi.resetModules();
});

describe("/redeem", () => {
  const props = async (query: { code?: string; claim?: string }) => {
    let seen: Record<string, unknown> = {};
    vi.doMock("@/components/gift/RedeemForm", () => ({ RedeemForm: (p: Record<string, unknown>) => { seen = p; return null; } }));
    const { default: Page } = await import("@/app/redeem/page");
    renderToStaticMarkup(await Page({ searchParams: Promise.resolve(query) }));
    return seen;
  };

  it("claims by itself only when signed in, with a real code, on the way back from sign-in", async () => {
    const code = "ABCD-2345-EFGH";
    h.user = { email: "a@b.co" };
    expect((await props({ code, claim: "1" })).autoClaim).toBe(true);
    vi.resetModules();
    expect((await props({ code })).autoClaim).toBe(false);
    vi.resetModules();
    expect((await props({ code: "nope", claim: "1" })).autoClaim).toBe(false);
    vi.resetModules();
    h.user = null;
    expect((await props({ code, claim: "1" })).autoClaim).toBe(false);
  });

  it("signed out: one button, and it carries the code and the claim through sign-in", async () => {
    const { RedeemForm } = await import("@/components/gift/RedeemForm");
    const html = renderToStaticMarkup(<RedeemForm initialCode="ABCD-2345-EFGH" signedIn={false} email={null} />);
    expect(text(html)).toContain("Open your gift");
    expect(html).toContain(`href="/login?next=${encodeURIComponent("/redeem?code=ABCD-2345-EFGH&claim=1")}"`);
  });
});

describe("/login", () => {
  const login = async (next: string) => {
    h.next = next;
    const { default: Page } = await import("@/app/login/page");
    return text(renderToStaticMarkup(<Page />));
  };

  it("speaks to the gift recipient when they come from /redeem", async () => {
    const t = await login("/redeem?code=ABCD-2345-EFGH&claim=1");
    expect(t).toContain("Open your gift");
    expect(t).toContain("Email me my link");
    expect(t).not.toMatch(/10 free Ink|thought leaders|sermons/);
    expect(t).toContain("Terms of Service");
  });

  it("is unchanged for everyone else", async () => {
    const t = await login("/dashboard");
    expect(t).toContain("Dictate the draft.");
    expect(t).toContain("Sign in with Email");
    expect(t).toContain("10 free Ink to start.");
    expect(t).not.toContain("Open your gift");
  });
});
