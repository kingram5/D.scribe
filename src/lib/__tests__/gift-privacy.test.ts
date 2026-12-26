/** The address of a gift page opens the gift, so no third-party tag may load there (BMO 2026-12-26). */
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { holdsGiftLink } from "@/lib/gift-privacy";

const at = (p: string) => holdsGiftLink(`https://www.d-scribe.app${p}`);
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("holdsGiftLink", () => {
  it.each(["/gift/thanks?session_id=cs_live_x", "/gift/print?session_id=cs_live_x", "/redeem?code=ABCD-1234-EFGH", "/redeem", "/redeem/",
    "/login?next=%2Fredeem%3Fcode%3DABCD-1234-EFGH%26claim%3D1"])("blocks %s", (p) => expect(at(p)).toBe(true));
  it.each(["/", "/gift", "/gift?utm_source=facebook", "/pricing", "/dashboard", "/login", "/login?next=%2Fdashboard", "/login?next=%2Fredeemable"])("allows %s", (p) => expect(at(p)).toBe(false));
});

describe("wiring", () => {
  it("every tag checks before it loads", () => {
    expect(read("src/components/analytics/MarketingPixels.tsx")).toContain("&& !trackersBlocked()");
    expect(read("src/components/analytics/VercelAnalytics.tsx")).toContain("&& !trackersBlocked()");
    expect(read("instrumentation-client.ts")).toMatch(/if \(!trackersBlocked\(\)\) \{\s*analytics\.init\(/);
  });
  it("links into gift pages are full page loads, never next/link", () => {
    for (const f of ["src/app/gift/page.tsx", "src/components/gift/RedeemForm.tsx"]) expect(read(f)).not.toMatch(/<Link[^>]*(\/redeem|loginHref)/);
  });
});
