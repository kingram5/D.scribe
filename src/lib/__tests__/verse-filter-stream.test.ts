import { expect, it, vi, afterEach } from "vitest";
import { placeVerses } from "../quote-lookup/chapter-verses";
import { verseFilter, withVerseTags } from "../quote-lookup/verse-tags";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const REPLY = "So, 3 < 4 and  two spaces.\n\nA verse, a <b>versed</b> man; <v and </ver too. What did he say? ";

it("passes a reply without a tag through untouched, wherever the stream cuts it", async () => {
  for (const translation of [null, "NLT", "NIV", "KJV"]) {
    for (let a = 0; a <= REPLY.length; a++) for (const b of [a, Math.min(a + 1, REPLY.length), Math.min(a + 7, REPLY.length)]) {
      const f = verseFilter(translation);
      let out = "";
      for (const part of [REPLY.slice(0, a), REPLY.slice(a, b), REPLY.slice(b)]) out += await f.push(part);
      expect(out + f.end()).toBe(REPLY);
      expect(f.searches()).toBe(0);
    }
  }
});

it("holds nothing back once a word is clearly not a tag", async () => {
  const f = verseFilter("NLT");
  for (const token of ["Tell", " me", " about", " that", " morning", "."]) expect(await f.push(token)).toBe(token);
});

it("says only the reference when the search hangs or fails", async () => {
  vi.stubEnv("SEARCH_API_KEY", "test"); vi.stubEnv("SEARCH_API_PROVIDER", "tavily");
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const started = Date.now();
  expect(await verseFilter("NLT").push('Listen. <verse ref="John 3:16"/> Well?')).toBe("Listen. John 3:16. Well?");
  expect(Date.now() - started).toBeLessThan(8_000);
  vi.stubGlobal("fetch", async () => { throw new Error("down"); });
  expect(await verseFilter("NIV").push('Listen. <verse ref="John 3:16"/> Well?')).toBe("Listen. John 3:16. Well?");
}, 12_000);

it("leaves a chapter with no chosen scripture exactly as written", () => {
  const chapter = 'He said "go" (John, 3) and  left.\n\n[VERSE] "Quoted" (Isaiah 43:19, NLT).';
  expect(placeVerses(chapter, [])).toBe(chapter);
});

it("nests speech inside a verse, so he still sees his own tag next turn", async () => {
  const quote_text = "Then Jesus said, \u201cCome to me, and I will give you rest.";
  const source = { label: "NLT", name: "New Living Translation", searched: true, ready: true, find: async () => ({ quote_text, source_author: "", source_title: "", source_url: "" }) };
  const tag = '<verse ref="Matthew 11:28"/>';
  const said = await verseFilter("NLT", source).push(tag);
  expect(said).toBe("\u201cThen Jesus said, \u2018Come to me, and I will give you rest.\u2019\u201d (Matthew 11:28, NLT).");
  expect(withVerseTags(said)).toBe(tag);
});
