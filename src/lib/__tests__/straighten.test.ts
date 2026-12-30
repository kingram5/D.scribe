// Which way up a page is, and what is sent to the reading models. The pictures
// and the turning are real; the models' replies are made up.
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askAboutPicture, NEXT_MODELS, NEXT_RATES } from "@/lib/claude-next";
import { isTurn, straighten, turnFor } from "@/lib/documents/straighten";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const asked: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
let reply: () => Response;
const says = (text: string) => () => Response.json({ content: [{ type: "thinking", thinking: "" }, { type: "text", text }], usage: { input_tokens: 700, output_tokens: 20 }, stop_reason: "end_turn" });

beforeEach(() => {
  asked.length = 0;
  reply = says("top");
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => { asked.push(JSON.parse(String(init.body))); return reply(); });
});
afterEach(() => vi.unstubAllGlobals());

/** A white page with a red band along its top, then turned the way a phone might store it. */
async function page(turned: number): Promise<string> {
  const band = await sharp({ create: { width: 900, height: 150, channels: 3, background: "#d02020" } }).png().toBuffer();
  const upright = await sharp({ create: { width: 900, height: 1300, channels: 3, background: "#ffffff" } }).composite([{ input: band, top: 0, left: 0 }]).png().toBuffer();
  return (await sharp(upright).rotate(turned).jpeg().toBuffer()).toString("base64");
}
async function redIsOnTop(base64: string): Promise<boolean> {
  const { data, info } = await sharp(Buffer.from(base64, "base64")).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => data[(y * info.width + x) * info.channels + 1]; // green: low on red, high on white
  return info.width === 900 && info.height === 1300 && at(450, 60) < 100 && at(450, 1200) > 200;
}

describe("which edge is the top", () => {
  it("reads the word however it is dressed up, and nothing else", () => {
    expect(["**top**", "Top.", " right\n", "**Bottom**", "left"].map(turnFor)).toEqual([0, 0, 270, 180, 90]);
    expect(["", "top or left", "I can't tell", "topmost", "constructor"].map(turnFor)).toEqual([null, null, null, null, null]);
  });

  it.each([[0, "top"], [90, "**right**"], [180, "bottom"], [270, "left"]])("a page stored %i degrees round is put upright", async (turned, answer) => {
    reply = says(answer);
    const r = await straighten(await page(turned));
    expect(await redIsOnTop(r.picture)).toBe(true);
    expect(r.check).toEqual({ input_tokens: 700, output_tokens: 20 });
  });

  it("asks with a small copy, not the page itself", async () => {
    await straighten(await page(0));
    expect(asked).toHaveLength(1);
    expect(asked[0].model).toBe("claude-haiku-5-5");
    const sent = await sharp(Buffer.from(asked[0].messages[0].content[0].source.data, "base64")).metadata();
    expect(Math.max(sent.width!, sent.height!)).toBe(768);
  });

  it("the writer's own turn wins and nothing is asked, a full circle included", async () => {
    expect(await redIsOnTop((await straighten(await page(270), 90)).picture)).toBe(true);
    const same = await page(0);
    expect((await straighten(same, 0)).picture).toBe(same);
    expect(asked).toHaveLength(0);
    expect([0, 90, 180, 270].every(isTurn)).toBe(true);
    expect([45, 360, "90", null, undefined].some(isTurn)).toBe(false);
  });

  it("an odd answer, an error, or a dropped line leaves the page as it came", async () => {
    const same = await page(90);
    for (const r of [says("sideways"), says(""), () => new Response("busy", { status: 529 }), () => { throw new Error("dropped"); }]) {
      reply = r;
      expect(await straighten(same)).toMatchObject({ picture: same, turned: 0, problem: expect.any(String) });
    }
    expect(await straighten("bm90IGEgcGljdHVyZQ==")).toMatchObject({ picture: "bm90IGEgcGljdHVyZQ==", turned: 0 });
  });

  it("a server without the picture library still reads the page", async () => {
    vi.resetModules();
    vi.doMock("sharp", () => { throw new Error("could not load the sharp module"); });
    const alone = await import("@/lib/documents/straighten");
    expect(await alone.straighten("AAAA")).toMatchObject({ picture: "AAAA", turned: 0, problem: expect.any(String) });
    expect(await alone.straighten("AAAA", 90)).toMatchObject({ picture: "AAAA", turned: 0 });
    vi.doUnmock("sharp");
    vi.resetModules();
  });
});

describe("asking about a picture", () => {
  it("sends no temperature, asks for low effort, and skips the thinking in the reply", async () => {
    reply = says("<page>hello</page>");
    const r = await askAboutPicture("AAAA", "Copy.", { model: NEXT_MODELS.sonnet56, system: "S", maxTokens: 10_000, timeoutMs: 1000 });
    expect(asked[0]).toMatchObject({ model: "claude-sonnet-5-6", max_tokens: 10_000, output_config: { effort: "low" }, system: "S" });
    expect(asked[0]).not.toHaveProperty("temperature");
    expect(asked[0]).not.toHaveProperty("thinking");
    expect(r).toEqual({ text: "<page>hello</page>", usage: { input_tokens: 700, output_tokens: 20 }, stopReason: "end_turn" });
    expect(NEXT_RATES.sonnet56).toMatchObject({ in: 2, out: 10 });
  });
});
