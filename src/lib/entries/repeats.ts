/**
 * Prayers that are probably the same one twice: said in a recording and also
 * written in a document. Pure code, no model. It only ever points at a pair; the
 * author decides.
 *
 * Two texts are compared word by word IN ORDER, so prayers that merely share a
 * subject don't match. Words many prayers use count for little: openings, closings
 * and a phrase this author always prays are not a repeat.
 */
export interface Comparable { id: string; words: string | null; keptBeside?: string[] | null }

/** How alike two must be, from 0 to 1. Short ones need more: one word can be the whole difference. */
export const ALIKE = 0.75;
export const ALIKE_SHORT = 0.92;
const SHORT = 12;
/** Or: nearly all of the shorter one is inside the other, which isn't more than twice as long. */
const INSIDE = 0.92;

const FILLERS = new Set("um umm uh uhh uhm er erm ah hm hmm mm mhm mmhmm".split(" "));
// Transcription writes "4 chairs" where the author typed "four".
const DIGITS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
const STOCK = new Set("lord god father jesus christ heavenly holy dear almighty amen name pray prayer thank thanks bless please you your we our i me my the a of to in for and this day".split(" "));

/** The words as they sound: no capitals, punctuation, fillers or stutters, and small numbers as words. */
export function soundsLike(text: string): string[] {
  const all = text.normalize("NFKC").toLowerCase().replace(/['\u2019\u2018]/g, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return all.map((w) => DIGITS[+w] ?? w).filter((w) => !FILLERS.has(w)).filter((w, i, kept) => w !== kept[i - 1]);
}

const countOf = (list: string[]) => list.reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map<string, number>());

/** The heaviest run of words both have in the same order. */
function inOrder(a: string[], b: string[], weigh: (w: string) => number): number {
  let prev = new Float64Array(b.length + 1);
  for (const w of a) {
    const cur = new Float64Array(b.length + 1);
    const weight = weigh(w);
    for (let j = 1; j <= b.length; j++) cur[j] = w === b[j - 1] ? prev[j - 1] + weight : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length];
}

export interface Alike { first: string; second: string; score: number; repeat: boolean }

/** Every pair worth a look, with its score. `floor` lets a test see the near misses too. */
export function compareAll(entries: Comparable[], floor = 1): Alike[] {
  const list = entries.flatMap((e) => {
    const words = soundsLike(e.words ?? "");
    return words.length ? [{ id: e.id, words, bag: countOf(words), total: 0, own: 0 }] : [];
  });
  const books = new Map<string, number>();
  for (const e of list) for (const w of e.bag.keys()) books.set(w, (books.get(w) ?? 0) + 1);
  // A word only this pair has counts in full; one that more prayers share counts for less.
  const weigh = (w: string) => (STOCK.has(w) ? 0.25 : 1) / Math.max(1, books.get(w)! - 1);
  for (const e of list) {
    e.total = e.words.reduce((n, w) => n + weigh(w), 0);
    e.own = e.words.filter((w) => !STOCK.has(w)).length;
  }
  const judge = (a: (typeof list)[number], b: (typeof list)[number], shared: number) => {
    const both = (2 * shared) / (a.total + b.total);
    const [short, long] = a.words.length <= b.words.length ? [a, b] : [b, a];
    const small = Math.min(a.own, b.own) < SHORT;
    const inside = !small && short.words.length * 2 >= long.words.length && shared / short.total >= INSIDE;
    return { score: both, repeat: inside || both >= (small ? ALIKE_SHORT : ALIKE) };
  };
  const out: Alike[] = [];
  list.forEach((a, i) => {
    for (const b of list.slice(i + 1)) {
      // The same words in any order: never less than the real score, and quick.
      let most = 0;
      for (const [w, n] of a.bag) most += Math.min(n, b.bag.get(w) ?? 0) * weigh(w);
      const bound = judge(a, b, most);
      if (!bound.repeat && bound.score < floor) continue;
      const real = judge(a, b, inOrder(a.words, b.words, weigh));
      if (real.repeat || real.score >= floor) out.push({ first: a.id, second: b.id, ...real });
    }
  });
  return out;
}

/** The pairs to ask about, in reading order. A prayer is in one pair at a time: with three
 *  alike, the next pair shows up once this one is settled. */
export function findRepeats(entries: Comparable[]): { first: string; second: string }[] {
  const kept = new Map(entries.map((e) => [e.id, new Set(e.keptBeside ?? [])]));
  const taken = new Set<string>();
  return compareAll(entries)
    .filter((p) => p.repeat && !kept.get(p.first)!.has(p.second) && !kept.get(p.second)!.has(p.first))
    .sort((x, y) => y.score - x.score)
    .filter((p) => !taken.has(p.first) && !taken.has(p.second) && !!taken.add(p.first) && !!taken.add(p.second))
    .sort((x, y) => entries.findIndex((e) => e.id === x.first) - entries.findIndex((e) => e.id === y.first))
    .map(({ first, second }) => ({ first, second }));
}
