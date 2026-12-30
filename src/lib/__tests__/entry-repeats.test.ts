import { describe, expect, it } from "vitest";
import { findRepeats, soundsLike, type Comparable } from "@/lib/entries/repeats";

const book = (...words: (string | null)[]): Comparable[] => words.map((w, i) => ({ id: "abcdefghijklmnopqrstuvwxyz"[i], words: w }));
const pairs = (list: Comparable[]) => findRepeats(list).map((p) => p.first + p.second);

const TYPED = "Lord, thank you for my mother's hands, spotted now and never still. They buttoned me and they folded over mine at the hospital. Make mine that useful. In Jesus' name, Amen.";
const SPOKEN = "lord thank you for my mothers hands um spotted now and and never still they buttoned me, and they folded over mine at the, uh, hospital. Make mine that useful in Jesus name amen";

describe("the same prayer twice", () => {
  it("hears past fillers, stutters, capitals and punctuation", () => {
    expect(soundsLike("Um, the the Lord\u2019s house \u2014 mm-hmm.")).toEqual(["the", "lords", "house"]);
    expect(soundsLike("4 chairs, 40 plates")).toEqual(["four", "chairs", "40", "plates"]);
    expect(pairs(book(SPOKEN, TYPED))).toEqual(["ab"]);
  });
  it("and past a few words heard wrong or changed", () => {
    expect(pairs(book(SPOKEN.replace("spotted", "spot it").replace("useful", "used full"), TYPED))).toEqual(["ab"]);
  });
  it("sees a prayer that lost its last lines in one of the two", () => {
    expect(pairs(book(TYPED + " And one more thing before I go to sleep tonight.", TYPED))).toEqual(["ab"]);
  });
  it("finds two very short ones only when they are the same", () => {
    expect(pairs(book("Jesus. Just, um, be with Marcy.", "Jesus, just be with Marcy."))).toEqual(["ab"]);
    expect(pairs(book("Jesus, just be with Marcy.", "Jesus, just be with Dad."))).toEqual([]);
    expect(pairs(book("Lord, thank you for rain. In Jesus' name, Amen.", "Lord, thank you for bread. In Jesus' name, Amen."))).toEqual([]);
    expect(pairs(book("Lord, be with my mom in the hospital tonight. Hold her hand. Amen.", "Lord, be with my dad in the hospital tonight. Hold his hand. Amen."))).toEqual([]);
  });
});

describe("two different prayers", () => {
  it("about the same thing", () => {
    expect(pairs(book(
      TYPED,
      "Lord, thank you for my mother's hands. When they shake I pretend not to see it, and she pretends I don't. Steady them for the stitching she loves. In Jesus' name, Amen.",
      "Lord, my mother is in the hospital and I'm holding her hand. Make her still tonight. In Jesus' name, Amen.",
    ))).toEqual([]);
  });
  it("that open and close the same way", () => {
    const open = "Heavenly Father, we come before you today and we thank you for this day.";
    const close = "We ask all of this in the mighty and holy name of your son Jesus Christ our Lord, Amen.";
    expect(pairs(book(...["Bless the farmers, their tractors and their tired backs.", "Comfort Ellen, whose house burned on Friday.", "Steady the hands of whoever flies my daughter home.", "Forgive the gossip I passed along at the salon."].map((m) => `${open} ${m} ${close}`)))).toEqual([]);
  });
  it("built on the pattern this author always prays", () => {
    const many = ["the drive home", "table grace", "a sick kid", "the test results", "rain", "my husband's back", "the new hire", "siblings who fight", "the empty nest", "coffee", "a hard boss", "the dog we lost"]
      .map((f) => `Lord, here I am again with ${f}. I don't have the big words today, just the ones I've got. Hold what I can't hold, and let me quit pretending that I can. Amen.`);
    expect(pairs(book(...many))).toEqual([]);
    expect(pairs(book(...many, many[3].replace("again", "um, again")))).toEqual(["dm"]);
  });
});

describe("what the author already decided", () => {
  it("keeping both sticks, whichever of the two it was written on", () => {
    const [a, b] = book(SPOKEN, TYPED);
    expect(pairs([{ ...a, keptBeside: ["b"] }, b])).toEqual([]);
    expect(pairs([a, { ...b, keptBeside: ["a"] }])).toEqual([]);
    expect(pairs([{ ...a, keptBeside: ["gone"] }, b])).toEqual(["ab"]);
  });
  it("a third copy is still asked about, one pair at a time", () => {
    const three = book(SPOKEN, TYPED, TYPED);
    expect(pairs(three)).toHaveLength(1);
    const kept = three.map((e) => (e.id === "b" ? { ...e, keptBeside: ["c"] } : e));
    expect(pairs(kept)).toHaveLength(1);
    expect(pairs(kept)).not.toContain("bc");
  });
  it("a prayer with no words yet is never one", () => {
    expect(pairs(book(null, null, "", "Um."))).toEqual([]);
  });
});

it("a full book of long prayers is compared quickly", () => {
  const rows = Array.from({ length: 200 }, (_, i) => Array.from({ length: 400 }, (_, k) => `w${(i * 7919 + k * k * 31) % 3000}`).join(" "));
  const t0 = performance.now();
  findRepeats(rows.map((words, i) => ({ id: String(i), words })));
  expect(performance.now() - t0).toBeLessThan(3000);
});
