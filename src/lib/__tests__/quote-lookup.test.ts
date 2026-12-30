import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ model: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/claude-lite", () => ({ askClaudeWithUsage: mocks.model, cleanJson: (text: string) => text }));

import { lookUpQuotes, UnreadableAnswerError, type LookupInput } from "../quote-lookup";
import { lookUpVerse, parseVerseRef } from "../quote-lookup/bible";
import { citedLines, findOnPage, parseWikiquote, trimOuterQuotes } from "../quote-lookup/wikiquote";

const PAGE = `== Quotes ==
=== ''Up From Slavery'' (1901) ===
* '''Few things can help an individual more than to place responsibility on him, and to let him know that you trust him.'''
** Chapter XI: Making Their Beds
* It is never too late to be what you might have been.
* Nothing ever comes to me, that is worth having, except as the result of hard work. (3 May 1899)
== Misattributed ==
* The best way to find out if you can trust somebody is to trust them at once.
** Actually by someone else (1950)
== Quotes about Washington ==
* He trusted every person who worked for him and it showed in the work.
** A Friend, Memoir (1920)
`;
const page = parseWikiquote("Booker T. Washington", PAGE);

describe("verse lookup", () => {
  it("reads references and refuses ones that are not short passages", () => {
    expect(parseVerseRef("Isaiah 43:18-19")).toMatchObject({ chapter: 43, from: 18, to: 19 });
    expect(parseVerseRef("I John 4:18")).toMatchObject({ chapter: 4, from: 18 });
    expect(parseVerseRef("Romans 8")).toBeNull();
    expect(parseVerseRef("Hezekiah 3:1")).toBeNull();
  });
  it("copies the words from the stored Bible and names the translation", async () => {
    const verse = await lookUpVerse(parseVerseRef("Psalm 56:3")!, "BSB");
    expect(verse).toMatchObject({ quote_text: "When I am afraid, I put my trust in You.", source_author: "Berean Standard Bible", source_title: "Psalm 56:3 (BSB)" });  });
  it("offers nothing for a verse that does not exist, runs long, or starts mid-sentence", async () => {
    expect(await lookUpVerse(parseVerseRef("1 Corinthians 13:4-7")!, "BSB")).toBeNull();
    expect(await lookUpVerse(parseVerseRef("John 99:1")!, "BSB")).toBeNull();
    expect(await lookUpVerse(parseVerseRef("Luke 13:11-13")!, "BSB")).toBeNull();
  });
});

describe("famous quote check", () => {
  it("returns the page's wording, not the remembered wording", () => {
    expect(findOnPage("Few things help an individual more than to place responsibility upon him and to let him know you trust him.", page)).toEqual({
      ok: true, quote_text: "Few things can help an individual more than to place responsibility on him, and to let him know that you trust him.",
      source: "Up From Slavery (1901), Chapter XI: Making Their Beds",
    });
  });
  it("refuses a quote filed under a book with no citation of its own", () => {
    // 12/29: a real page files this under Middlemarch. It is not in Middlemarch.
    expect(findOnPage("It is never too late to be what you might have been.", page).ok).toBe(false);
  });
  it("refuses misattributed lines and lines by other people", () => {
    expect(findOnPage("The best way to find out if you can trust somebody is to trust them at once.", page)).toEqual({ ok: false, reason: "listed as misattributed, disputed or uncited" });
    expect(findOnPage("He trusted every person who worked for him and it showed in the work.", page).ok).toBe(false);
    expect(findOnPage("Leadership is the art of getting someone else to do something.", page)).toEqual({ ok: false, reason: "not on the page" });
  });
  it("takes a date written after the words as the citation, not as part of the quote", () => {
    const entry = page.good.find((g) => g.text.startsWith("Nothing ever comes"));
    expect(entry).toMatchObject({ text: "Nothing ever comes to me, that is worth having, except as the result of hard work.", source: "Up From Slavery (1901), 3 May 1899" });
  });
  it("lists only cited lines on the chapter's subject", () => {
    expect(citedLines([page], "trusting people with responsibility").map((l) => l.text)).toEqual([
      "Few things can help an individual more than to place responsibility on him, and to let him know that you trust him.",
    ]);
  });
  it("drops half a pair of quotation marks", () => {
    expect(trimOuterQuotes("\u201cBehold, I am doing a new thing.")).toBe("Behold, I am doing a new thing.");
    expect(trimOuterQuotes("He said, \u201cGo.\u201d")).toBe("He said, \u201cGo.\u201d");
  });
});

describe("lookUpQuotes", () => {
  const chapter: LookupInput = { title: "Trust quickly", summary: "Give people responsibility early.", keyPoints: [], audience: "Business & Economics", saved: [], shown: [] };
  const usage = { input_tokens: 300, output_tokens: 90 };
  const answer = (value: unknown) => ({ text: JSON.stringify(value), usage });
  const suggestions = {
    verses: [{ reference: "Psalm 56:3", relevance_note: "Fear" }],
    quotes: [{ quote: "Few things can help an individual more than to place responsibility on him, and to let him know that you trust him.", author: "Booker T. Washington", relevance_note: "Trust" }],
    voices: [], saved: [],
  };
  const pages = vi.fn();
  beforeEach(() => {
    mocks.model.mockReset();
    pages.mockReset().mockImplementation(async () => new Response(JSON.stringify({ query: { pages: [{ title: "Booker T. Washington", revisions: [{ slots: { main: { content: PAGE } } }] }] } })));
    vi.stubGlobal("fetch", pages);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("never puts scripture in a secular chapter, even when the model offers it", async () => {
    mocks.model.mockResolvedValue(answer(suggestions));
    const { items } = await lookUpQuotes(chapter);
    expect(items.map((i) => i.source_type)).toEqual(["book"]);
    expect(items[0].source_url).toBe("https://en.wikiquote.org/wiki/Booker_T._Washington");
  });
  it("sends only the person's name to the lookup", async () => {
    mocks.model.mockResolvedValue(answer(suggestions));
    await lookUpQuotes({ ...chapter, summary: "Private family story" });
    const asked = decodeURIComponent(String(pages.mock.calls[0][0]));
    expect(asked).toContain("Booker"); expect(asked).not.toMatch(/Private|responsibility/);
  });
  it("still shows verses when the lookup is down", async () => {
    pages.mockRejectedValue(new Error("offline"));
    mocks.model.mockResolvedValue(answer(suggestions));
    const { items } = await lookUpQuotes({ ...chapter, audience: "Christian Living", translation: "ESV" });
    expect(items.map((i) => i.source_title)).toEqual(["Psalm 56:3 (BSB)"]);
  });
  it("drops NLT verses when there is no search, instead of swapping in another translation", async () => {
    vi.stubEnv("SEARCH_API_KEY", "");
    mocks.model.mockResolvedValue(answer({ ...suggestions, quotes: [] }));
    const result = await lookUpQuotes({ ...chapter, audience: "Christian Living", translation: "NLT" });
    vi.unstubAllEnvs();
    expect(result).toMatchObject({ items: [], searches: 0 });
  });
  it("runs at most five verse searches", async () => {
    vi.stubEnv("SEARCH_API_KEY", "test"); vi.stubEnv("SEARCH_API_PROVIDER", "tavily");
    pages.mockImplementation(async () => new Response(JSON.stringify({ results: [] })));
    const verses = ["Psalm 56:3", "Psalm 23:1", "John 3:16", "John 11:35", "Isaiah 43:19", "Romans 8:28", "Joshua 1:9"].map((reference) => ({ reference }));
    mocks.model.mockResolvedValue(answer({ ...suggestions, verses, quotes: [] }));
    const result = await lookUpQuotes({ ...chapter, audience: "Christian Living", translation: "NLT" });
    vi.unstubAllEnvs();
    expect(result.searches).toBe(5); expect(pages).toHaveBeenCalledTimes(5);
  });
  it("never repeats a quote or verse already shown in the book", async () => {
    mocks.model.mockResolvedValue(answer(suggestions));
    const { items } = await lookUpQuotes({ ...chapter, translation: "NLT", shown: [
      { quote_text: "When I am afraid, I put my trust in You.", source_title: "Psalm 56:3 (BSB)" },
      { quote_text: suggestions.quotes[0].quote, source_title: "Up From Slavery" },
    ] });
    expect(items).toEqual([]);
  });
  it("tops up by line number only, and counts the small model at a third", async () => {
    mocks.model.mockResolvedValueOnce(answer({ verses: [], quotes: [], voices: ["Booker T. Washington"], saved: [] }))
      .mockResolvedValueOnce(answer([{ line: 1, quote: "Invented words.", relevance_note: "Trust" }, { line: 40 }]));
    const result = await lookUpQuotes(chapter);
    expect(result.items.map((i) => i.quote_text)).toEqual([suggestions.quotes[0].quote]);
    expect(result.usage).toEqual({ input_tokens: 400, output_tokens: 120 });
  });
  it("keeps what was confirmed when the top-up fails", async () => {
    mocks.model.mockResolvedValueOnce(answer(suggestions)).mockRejectedValueOnce(new Error("slow"));
    // "Hard work" leaves a second cited line to choose from, so the top-up runs.
    expect((await lookUpQuotes({ ...chapter, summary: "The result of hard work." })).items).toHaveLength(1);
    expect(mocks.model).toHaveBeenCalledTimes(2);
  });
  it("gives a clear error when the answer can't be read", async () => {
    mocks.model.mockResolvedValue({ text: "Sorry", usage });
    await expect(lookUpQuotes(chapter)).rejects.toBeInstanceOf(UnreadableAnswerError);
  });
});
