import { afterEach, describe, expect, it, vi } from "vitest";
import { postPatiently, unreadRecordings } from "@/lib/analysis-queue";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const tx = (id: string, n = 100) => ({ id, full_text: words(n), word_count: n });
const kp = (transcript_id: string, created_at = "t0") => ({ transcript_id, created_at });

describe("unreadRecordings", () => {
  it("reads every recording, oldest first, not just the newest", () => {
    expect(unreadRecordings([tx("talk", 510), tx("clip", 29)], [])).toEqual([
      { id: "talk", from: 0, total: 1 },
      { id: "clip", from: 0, total: 1 },
    ]);
  });
  it("never re-reads a recording that already has key points", () => {
    expect(unreadRecordings([tx("talk"), tx("clip")], [kp("clip"), kp("clip")]).map((r) => r.id)).toEqual(["talk"]);
  });
  it("skips empty recordings", () => {
    expect(unreadRecordings([{ id: "a", full_text: "", word_count: 0 }, { id: "b", full_text: null }, { id: "c", full_text: "x", word_count: 0 }], [])).toEqual([]);
  });
  it("resumes a half-read recording at the next part", () => {
    const [r] = unreadRecordings([tx("long", 7000)], [kp("long")], { long: 1 });
    expect(r.from).toBe(1);
    expect(r.total).toBeGreaterThan(1);
  });
  it("does not re-read a part the server saved but the browser never heard about", () => {
    expect(unreadRecordings([tx("long", 7000)], [kp("long", "t0"), kp("long", "t0"), kp("long", "t1")], { long: 1 })[0].from).toBe(2);
    expect(unreadRecordings([tx("short")], [kp("short")], { short: 0 })).toEqual([]);
  });
  it("trusts a finished recording that held no points, unless the book has none at all", () => {
    expect(unreadRecordings([tx("a"), tx("b")], [kp("a")], { b: "done" })).toEqual([]);
    expect(unreadRecordings([tx("b")], [], { b: "done" })).toHaveLength(1);
  });
});

describe("postPatiently", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (status: number, headers = {}) => new Response("{}", { status, headers });

  it("waits out the limit and sends the same call again", async () => {
    const f = vi.fn().mockResolvedValueOnce(reply(429, { "Retry-After": "7" })).mockResolvedValueOnce(reply(200));
    vi.stubGlobal("fetch", f);
    const sleep = vi.fn().mockResolvedValue(undefined);
    expect((await postPatiently("/x", { a: 1 }, undefined, sleep)).status).toBe(200);
    expect(sleep).toHaveBeenCalledWith(7500);
    expect(f.mock.calls[1]).toEqual(f.mock.calls[0]);
  });
  it("gives up after a few tries and never repeats any other failure", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const limited = vi.fn().mockImplementation(async () => reply(429));
    vi.stubGlobal("fetch", limited);
    expect((await postPatiently("/x", {}, undefined, sleep)).status).toBe(429);
    expect(limited).toHaveBeenCalledTimes(4);
    const broke = vi.fn().mockResolvedValue(reply(402));
    vi.stubGlobal("fetch", broke);
    await postPatiently("/x", {}, undefined, sleep);
    expect(broke).toHaveBeenCalledTimes(1);
  });
});
