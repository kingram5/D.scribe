import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseVerseRef, verseSource } from "../quote-lookup/bible";
import { placeVerses } from "../quote-lookup/chapter-verses";
import { settleWording } from "../quote-lookup/verse-search";
import { verseFilter, verseIsTooSoon, verseRule, withVerseTags } from "../quote-lookup/verse-tags";
import { needsWordingNote, scriptureCredits } from "../quote-notes";

// Stand-in wording only: public-domain or made-up lines wearing the label. No
// real NLT or NIV text is kept in this repo, tests included.
const STORED = "Behold, I am about to do something new; even now it is coming. Do you not see it? Indeed, I will make a way in the wilderness and streams in the desert.";
const WORDS = "Behold, I will do a new thing; now it shall spring forth; shall ye not know it? I will even make a way in the wilderness, and rivers in the desert.";
const OTHER = "For I am doing something brand new, and it has already begun! I will make a pathway through the wilderness and rivers across the desert.";
const ref = parseVerseRef("Isaiah 43:19")!;
const page = (title: string, content: string, url = "https://www.biblegateway.com/passage/") => ({ title, content, url });
const settle = (...pages: ReturnType<typeof page>[]) => settleWording(pages, ref, "NLT", STORED);

const passage = page("Isaiah 43:19 NLT - Bible passage", `# Isaiah 43:19\n\nNew Living Translation\n\n**19** Behold, I will do a new thing;[[a](#fn-a)]\nnow it shall spring forth; shall ye not know it?([A](#cr-A))\nI will even make a way in the wilderness,\nand rivers in the desert.\n\n[Read full chapter](/isaiah-43)\n\n## Footnotes\n\n- 43:19 Or something else.`);
const manyVersions = page("Isaiah 43:19 Parallel: every version", `New International Version\n${OTHER}\n\nNew Living Translation\n${WORDS}\n\nEnglish Standard Version\nSomething else altogether is written here.`);

describe("reading a verse off search results", () => {
  it("strips the verse number and footnote marks and changes nothing else", () => {
    expect(settle(passage)).toBe(WORDS);
  });
  it("takes our translation from a page that lists many", () => {
    const elsewhere = { ...manyVersions, url: "https://other.example/" };
    expect(settle(manyVersions, elsewhere)).toBe(WORDS);
    expect(settleWording([manyVersions, elsewhere], ref, "NIV", STORED)).toBe(OTHER);
  });
  it("never settles on one ordinary page, whatever its label says", () => {
    const blog = page("Isaiah 43:19 NLT", `19 ${OTHER}`, "https://blog.example/a");
    expect(settle(blog)).toBeNull();
    expect(settle(blog, { ...blog, url: "https://blog.example/b" })).toBeNull();
    expect(settle({ ...manyVersions, url: "https://blog.example/c" })).toBeNull();
    expect(settle(blog, passage)).toBe(WORDS);
  });
  it("reads an inline quote with its label", () => {
    const inline = (url: string) => page("Verses for new seasons", `She held on to this: \u201c${WORDS}\u201d (Isaiah 43:19, NLT) and kept going.`, url);
    expect(settle(inline("https://one.example/"), inline("https://two.example/"))).toBe(WORDS);
  });
  it("needs both the reference and the translation to be named", () => {
    expect(settle(page("Isaiah 43:19 ESV", `19 ${WORDS}`))).toBeNull();
    expect(settle(page("Hope in hard times NLT", `New Living Translation\n${WORDS}`))).toBeNull();
    expect(settle(page("Isaiah 43:18 NLT", `18 ${WORDS}`))).toBeNull();
  });
  it("ignores translation names in a menu", () => {
    expect(settle(page("Isaiah 43:19 ESV", `New Living Translation\nNew International Version\nKing James Version\n\n19 ${WORDS}`))).toBeNull();
  });
  it("drops words that belong to another passage", () => {
    expect(settle(page("Isaiah 43:19 NLT", "19 Jesus wept beside the tomb while Martha and Mary were standing near him and many others mourned."))).toBeNull();
  });
  it("drops the verse when two results disagree, and prefers two that agree over one that does not", () => {
    const wrong = page("Isaiah 43:19 NLT", `19 ${OTHER}`);
    expect(settle(passage, wrong)).toBeNull();
    const at = (p: typeof passage, url: string) => ({ ...p, url });
    expect(settle(at(passage, "https://a.example/"), at(wrong, "https://b.example/"), at(manyVersions, "https://c.example/"))).toBe(WORDS);
  });
  it("reads on when the page starts a new paragraph inside the verse, and drops it when the end is missing", () => {
    const [one, two] = [WORDS.slice(0, WORDS.indexOf("I will even")).trim(), WORDS.slice(WORDS.indexOf("I will even"))];
    expect(settle(page("Isaiah 43:19 NLT", `19 ${one}\n\n${two}\n\nRead full chapter`))).toBe(WORDS);
    expect(settle(page("Isaiah 43:19 NLT", `19 ${one}\n\n${two}\n\nOur church meets on Sundays at nine and everyone is welcome to come along.`))).toBe(WORDS);
    const cut = page("Isaiah 43:19 NLT", `19 ${one}\n\nRead full chapter`);
    expect(settle(cut, { ...cut, url: "https://other.example/" })).toBeNull();
  });
  it("stops where the next translation starts, named or not", () => {
    expect(settle(page("Isaiah 43:19 NLT", `19 ${WORDS} NMB Behold, I do a new thing, and make a way in the desert.`))).toBe(WORDS);
    expect(settle(page("Isaiah 43:19 NLT", `19 ${WORDS}\n\nNMB\n\nBehold, I do a new thing, and make a way in the desert.`))).toBe(WORDS);
    expect(settle(page("Isaiah 43:19 NLT", `19 ${WORDS}\n\nBehold, I do a new thing, and make a way in the desert.`))).toBe(WORDS);
  });
  it("skips a section heading, and knows the chapter number stands for verse 1", () => {
    expect(settle(page("Isaiah 43:19 NLT - A New Thing", `# Isaiah 43:19 New Living Translation\n\n### A New Thing Is Coming\n\n19 ${WORDS}\n\n[Read full chapter](x)`))).toBe(WORDS);
    const first = parseVerseRef("Isaiah 43:1")!;
    expect(settleWording([page("Isaiah 43:1 NLT - A New Thing", `# Isaiah 43:1 New Living Translation\n\n### A New Thing Is Coming\n\n43 ${WORDS}\n\n#### Footnotes`)], first, "NLT", STORED)).toBe(WORDS);
  });
  it("takes the first-named translation of a shared page, and never the other one's words", () => {
    const bg = "https://www.biblegateway.com/passage/";
    const body = (first: string, second: string) => `# Isaiah 43:19 New Living Translation\n\n19 ${first}\n\n[Read full chapter](x)\n\n# Isaiah 43:19 New American Standard Bible 1995\n\n19 ${second}`;
    const start = WORDS.split(" ").slice(0, 7).join(" "), other = OTHER.split(" ").slice(0, 7).join(" ");
    expect(settle(page(`Isaiah 43:19 NLT;AMP - ${start} - Bible Gateway`, body(WORDS, OTHER), bg))).toBe(WORDS);
    // 12/30: our label over the other translation's words.
    expect(settle(page(`Isaiah 43:19 NASB1995;NLT - ${other} - Bible Gateway`, body(OTHER, WORDS), bg))).toBeNull();
    expect(settle(page(`Isaiah 43:19 NLT;AMP - ${start} - Bible Gateway`, body(OTHER, WORDS), bg))).toBeNull();
  });
  it("settles nothing when two translations open alike and both sit under our label", () => {
    const twin = WORDS.split(" ").slice(0, 8).join(" ") + " " + OTHER.split(" ").slice(8).join(" ");
    const start = WORDS.split(" ").slice(0, 7).join(" ");
    for (const [a, b] of [[WORDS, twin], [twin, WORDS]]) expect(settle(page(`Isaiah 43:19 NLT;NIV - ${start} - Bible Gateway`, `# Isaiah 43:19 New Living Translation\n\n19 ${a}\n\n[Read full chapter](x)\n\n# Isaiah 43:19 New Living Translation\n\n19 ${b}`, "https://www.biblegateway.com/passage/"))).toBeNull();
  });
  it("keeps a loose translation when the title quotes how it opens", () => {
    const romans = parseVerseRef("Romans 12:2")!;
    const nlt = "Don\u2019t copy the behavior and customs of this world, but let God transform you into a new person by changing the way you think. Then you will learn to know God\u2019s will for you, which is good and pleasing and perfect.";
    const nasb = "And do not be conformed to this world, but be transformed by the renewing of your mind, so that you may prove what the will of God is, that which is good and acceptable and perfect.";
    const bsb = "Do not be conformed to this world, but be transformed by the renewing of your mind. Then you will be able to test and approve what is the good, pleasing, and perfect will of God.";
    const bg = "https://www.biblegateway.com/passage/";
    const own = page("Romans 12:2 NLT - Don\u2019t copy the behavior and customs - Bible Gateway", `# Romans 12:2 New Living Translation\n\n2 ${nlt}\n\n[Read full chapter](x)`, bg);
    const mixed = page("Romans 12:2 NASB1995;NLT - And do not be conformed to this w - Bible Gateway", `New Living Translation\n\n2 ${nasb}\n\n[Read full chapter](x)`, bg);
    expect(settleWording([own, own, mixed], romans, "NLT", bsb)).toBe(nlt);
    expect(settleWording([mixed], romans, "NLT", bsb)).toBeNull();
  });
  it("drops half a footnote mark, even against a closing quote", () => {
    expect(settle(page("Isaiah 43:19 NLT", `19 ${WORDS})`))).toBe(WORDS);
  });
  it("pairs up speech marks the verse only half contains", () => {
    const cut = WORDS.replace(/^(\S+ \S+)/, "$1,\u201d says the Lord. \u201c");
    const got = settle(page("Isaiah 43:19 NLT", `19 ${cut}`))!;
    expect(got.startsWith("\u201c")).toBe(true);
    expect(got.endsWith("\u201d")).toBe(true);
  });
  it("reads our line on BibleGateway's page of every translation", () => {
    const all = page("Isaiah 43:19 - Bible Gateway", `Isaiah 43:19\n\n[NIV](/passage/?version=NIV)\n\n${OTHER}\n\n[NIVUK](/passage/?version=NIVUK)\n\n${OTHER}\n\n[NLV](/x)\n\nSee, I am doing something new for you today.\n\n[NLT](/passage/?version=NLT)\n\n${WORDS}\n\n[NMB](/x)\n\nBehold, I do a new thing, and make a way in the desert.`);
    expect(settle(all)).toBe(WORDS);
    expect(settleWording([all], ref, "NIV", STORED)).toBe(OTHER);
  });
  it("takes nothing from a table of translations or from readings that differ", () => {
    const bg = "https://www.biblegateway.com/passage/";
    const table = page("Isaiah 43:19 NIV;NLT", `New International Version | New Living Translation\n\n19 ${OTHER} | 19 ${WORDS}`, bg);
    expect(settle(table)).toBeNull();
    expect(settleWording([table], ref, "NIV", STORED)).toBeNull();
    const twice = page("Isaiah 43:19 - Bible Gateway", `# Isaiah 43:19 New Living Translation\n\n19 ${WORDS}\n\n[Read full chapter](x)\n\n# Isaiah 43:19 New Living Translation\n\n19 ${OTHER}`, bg);
    expect(settle(twice)).toBeNull();
  });
  it("puts back a lost space and drops a stray opening mark", () => {
    expect(settle(page("Isaiah 43:19 NLT", `19 " \u2018${WORDS.replace("know it? I", "know it?I")}`))).toBe(WORDS);
  });
  it("drops a cut-off verse", () => {
    expect(settle(page("Isaiah 43:19 NLT", "19 Behold, I will do a new thing; now it shall spring forth; shall ye..."))).toBeNull();
  });
});

describe("where a book's verses come from", () => {
  const fetched = vi.fn();
  const now = () => AbortSignal.timeout(2_000);
  beforeEach(() => {
    vi.stubEnv("SEARCH_API_KEY", "test"); vi.stubEnv("SEARCH_API_PROVIDER", "tavily");
    fetched.mockReset().mockImplementation(async () => new Response(JSON.stringify({ results: [{ title: passage.title, url: passage.url, raw_content: passage.content }] })));
    vi.stubGlobal("fetch", fetched);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("searches once for an NLT verse, sending only the reference and translation", async () => {
    expect(await verseSource("NLT").find(ref, now())).toEqual({
      quote_text: WORDS, source_author: "New Living Translation", source_title: "Isaiah 43:19 (NLT)",
      source_url: "https://www.biblegateway.com/passage/?search=Isaiah%2043%3A19&version=NLT",
    });
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetched.mock.calls[0][1].body)).toMatchObject({ query: "Isaiah 43:19 NLT", search_depth: "basic" });
  });
  it("never searches for a passage that does not exist", async () => {
    expect(await verseSource("NIV").find(parseVerseRef("John 99:1")!, now())).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });
  it("is not ready without a key, or with a provider that would open Bible sites itself", () => {
    expect(verseSource("NLT").ready).toBe(true);
    vi.stubEnv("SEARCH_API_PROVIDER", "brave"); expect(verseSource("NLT").ready).toBe(false);
    vi.stubEnv("SEARCH_API_PROVIDER", "tavily"); vi.stubEnv("SEARCH_API_KEY", ""); expect(verseSource("NLT").ready).toBe(false);
  });
  it("uses the stored text for KJV, and the BSB for everything else", async () => {
    expect((await verseSource("KJV").find(ref, now()))?.source_title).toBe("Isaiah 43:19 (KJV)");
    expect(verseSource("ESV").label).toBe("BSB"); expect(verseSource(null).label).toBe("BSB");
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("scripture in the interview", () => {
  const run = async (filter: ReturnType<typeof verseFilter>, reply: string, size: number) => {
    let out = "";
    for (let i = 0; i < reply.length; i += size) out += await filter.push(reply.slice(i, i + size));
    return out + filter.end();
  };
  const found = { quote_text: WORDS, source_author: "New Living Translation", source_title: "", source_url: "" };
  const source = (verse: typeof found | null) => ({ label: "NLT", name: "New Living Translation", searched: true, ready: true, find: vi.fn(async () => verse) });

  it.each([1, 3, 7, 500])("swaps the tag for the looked-up words, %i characters at a time", async (size) => {
    const filter = verseFilter("NLT", source(found));
    expect(await run(filter, 'One comes to mind. <verse ref="Isaiah 43:19"/> Where were you, 2 < 3 aside?', size))
      .toBe(`One comes to mind. \u201c${WORDS}\u201d (Isaiah 43:19, NLT). Where were you, 2 < 3 aside?`);
    expect(filter.searches()).toBe(1);
  });
  it("says only the reference when the words can't be settled, and nothing for a made-up passage", async () => {
    expect(await run(verseFilter("NLT", source(null)), 'Look at this. <verse ref="Isaiah 43:19"/> Then?', 4)).toBe("Look at this. Isaiah 43:19. Then?");
    expect(await run(verseFilter("NLT", source(null)), 'Look. <verse ref="John 99:1"/>', 4)).toBe("Look. ");
  });
  it("never shows a broken tag", async () => {
    expect(await run(verseFilter("NLT", source(found)), 'Look. <verse ref="Isaiah', 4)).toBe("Look. ");
    expect(await run(verseFilter("NLT", source(found)), "Look. <verse Isaiah 43:19/> Where were you?", 4)).toBe("Look.  Where were you?");
  });
  it.each(["<verse ref='Isaiah 43:19'/>", '<verse ref="Isaiah 43:19">', '<verse ref="Isaiah 43:19" version="NLT"/>', '<verse ref="Isaiah 43:19"></verse>'])("reads a tag written a little differently: %s", async (tag) => {
    expect(await run(verseFilter("NLT", source(found)), `Look. ${tag} Where were you?`, 5)).toBe(`Look. \u201c${WORDS}\u201d (Isaiah 43:19, NLT). Where were you?`);
  });
  it("still names a real verse whose stored words start mid-sentence", async () => {
    expect(await run(verseFilter("NLT", source(null)), 'Look. <verse ref="Luke 13:11"/>', 5)).toBe("Look. Luke 13:11.");
  });
  it("shows him his own earlier turns with the tag, not the words", () => {
    expect(withVerseTags(`One. \u201c${WORDS}\u201d (Isaiah 43:19, NLT). Where were you?`)).toBe('One. <verse ref="Isaiah 43:19"/> Where were you?');
    expect(withVerseTags("You said \u201cI waited.\u201d Why?")).toBe("You said \u201cI waited.\u201d Why?");
  });
  it("looks up at most three verses in a turn", async () => {
    const s = source(found);
    await run(verseFilter("NLT", s), '<verse ref="Isaiah 43:19"/>'.repeat(5), 50);
    expect(s.find).toHaveBeenCalledTimes(3);
  });
  it("offers a verse unasked only in a faith book, and not again within four turns", () => {
    expect(verseRule("NLT", true)).toContain("without being asked");
    expect(verseRule(null, false)).toContain("only when the author asks");
    const plain = { role: "assistant" as const, content: "What happened next?" };
    const quoted = { role: "assistant" as const, content: `\u201c${WORDS}\u201d (Isaiah 43:19, NLT). Where were you?` };
    expect(verseIsTooSoon([quoted, plain, plain, plain])).toBe(true);
    expect(verseIsTooSoon([quoted, plain, plain, plain, plain])).toBe(false);
  });
});

describe("a chosen verse in the finished chapter", () => {
  const verse = { id: "1", chapter_id: "c", quote_text: WORDS, source_author: "New Living Translation", source_title: "Isaiah 43:19 (NLT)", source_type: "scripture" as const, relevance_note: "", included: true, created_at: "" };
  const placed = `"${WORDS}" (Isaiah 43:19, NLT)`;
  it("puts the exact words where the marker is, once labelled", () => {
    expect(placeVerses("He meets you there. [[VERSE 1]] That includes the desk.", [verse])).toBe(`He meets you there. ${placed} That includes the desk.`);
    expect(placeVerses('I read it: "[[VERSE 1]]" (Isaiah 43:19, NLT).', [verse])).toBe(`I read it: ${placed}.`);
  });
  it("replaces words the model remembered under our label", () => {
    // 12/29, real run: the writer swapped in another translation and kept the label.
    expect(placeVerses(`He says \u201c${OTHER}\u201d (Isaiah 43:19, NLT). Go.`, [verse])).toBe(`He says ${placed}. Go.`);
  });
  it("leaves a true piece of the verse alone", () => {
    const short = 'He says "I will do a new thing" (Isaiah 43:19, NLT).';
    expect(placeVerses(short, [verse])).toBe(short);
  });
  it("never leaves a marker on the page, and ignores verses the writer did not pick", () => {
    expect(placeVerses("One. [[VERSE 4]] Two.", [verse])).toBe("One. Two.");
    expect(placeVerses("One. [[VERSE 1]] Two.", [{ ...verse, included: false }])).toBe("One. Two.");
  });
});

describe("what the writer is told", () => {
  it("asks for a wording check on everything except stored Bible text", () => {
    expect(needsWordingNote({ source_type: "scripture", source_title: "Isaiah 43:19 (NLT)" })).toBe(true);
    expect(needsWordingNote({ source_type: "book", source_title: "Up From Slavery (1901)" })).toBe(true);
    expect(needsWordingNote({ source_type: "scripture", source_title: "Isaiah 43:19 (BSB)" })).toBe(false);
    expect(needsWordingNote({ source_type: "scripture", source_title: "Isaiah 43:19 (KJV)" })).toBe(false);
  });
  it("adds a publisher credit only for the translations in the text", () => {
    expect(scriptureCredits("He read it aloud (John 3:16, NIV).")).toEqual([expect.stringContaining("Biblica")]);
    expect(scriptureCredits("(John 3:16-17 NLT) and (Psalm 56:3, BSB)")).toEqual([expect.stringContaining("Tyndale")]);
    expect(scriptureCredits("(Psalm 56:3, BSB), and NLT meetings at work")).toEqual([]);
  });
});
