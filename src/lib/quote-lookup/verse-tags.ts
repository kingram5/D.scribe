/**
 * Scripture in the interview, on the same lookup as the quote finder.
 *
 * T.H.E.O. never writes a verse out. He leaves a tag, <verse ref="John 3:16"/>,
 * and the words are put in from `verseSource` before the sentence reaches the
 * screen or the voice. When the wording can't be found, only the reference is
 * said; when the passage doesn't exist, nothing is.
 */
import type { BrainstormMessage } from "@/lib/brainstorm-session";
import { labelledTranslations } from "@/lib/quote-notes";
import { MAX_VERSES, parseVerseRef, passageExists, referenceOf, verseSource, type VerseSource } from "./bible";

/** A verse may be offered unasked only after this many of his turns without one. */
const QUIET_TURNS = 4;
/** Lookups in one turn. Each NLT or NIV verse is a web search. */
const MAX_PER_TURN = 3;
/** The author is waiting on the sentence, so this is shorter than the quote finder's limit. */
const VERSE_MS = 6_000;

/** Stable per project, so it sits in the cached part of the prompt. */
export function verseRule(translation: string | null | undefined, faith: boolean): string {
  const { name } = verseSource(translation);
  return `\n\nQUOTING SCRIPTURE. Never write out the words of a Bible verse yourself, not even one you know well. Put this tag where the verse should be heard, as a sentence of its own: <verse ref="Isaiah 43:19"/>. The studio replaces it with the words of the ${name} and the reference, and the author never sees the tag. One passage per tag, 1 to ${MAX_VERSES} verses, starting at the beginning of a sentence. What you say around it must still make sense if only the reference is heard. ${faith
    ? "You may offer one verse without being asked when a passage plainly speaks to what the author just told you. Most turns should have none. Offer it, then ask your one question."
    : "Bring scripture only when the author asks for it."}`;
}

/**
 * His earlier turns as he wrote them, with the tag back in place of the words.
 * Otherwise the conversation shows him filled-in verses, and he may start typing
 * verses from memory in the same form.
 */
export const withVerseTags = (reply: string): string =>
  reply.replace(/\u201c(?:[^\u201c\u201d]|\u201c[^\u201c\u201d]*\u201d)*\u201d \(([^()]+ \d+:\d+(?:-\d+)?), (?:NLT|NIV|KJV|BSB)\)\.?/g, '<verse ref="$1"/>');

/** For the private note: true when he has quoted a verse too recently to offer another unasked. */
export function verseIsTooSoon(messages: BrainstormMessage[]): boolean {
  return messages.filter((m) => m.role === "assistant").slice(-QUIET_TURNS).some((m) => labelledTranslations(m.content).length > 0);
}
export const VERSE_TOO_SOON_NOTE = "SCRIPTURE: you quoted a verse in the last few turns. Do not offer another one now unless the author asks for one.";

const OPEN = "<verse", CLOSE = "</verse";
const TAG = /^<verse\s+ref=["'\u201c]([^"'\u201d>]*)["'\u201d][^>]*>(?:\s*<\/verse>)?/;
const BROKEN_TAG = /^<\/?verse[^>]*>?/;
/** Longer than any real tag: it is broken, so stop holding the text back. */
const TAG_LIMIT = 400;

export interface VerseFilter {
  /** Text that is safe to show now. Waits when a tag needs a lookup. */
  push(delta: string): Promise<string>;
  /** Whatever is left when the reply ends. */
  end(): string;
  searches(): number;
}

/** Speech inside the verse takes single marks, closed if the verse stops mid-speech, because the verse itself sits in double ones. */
const speechInside = (text: string): string => {
  const open = (text.match(/\u201c/g) ?? []).length - (text.match(/\u201d/g) ?? []).length;
  return text.replace(/\u201c/g, "\u2018").replace(/\u201d/g, "\u2019") + (open > 0 ? "\u2019" : "");
};

export function verseFilter(translation: string | null | undefined, source: VerseSource = verseSource(translation)): VerseFilter {
  let held = "";
  let used = 0;

  const say = async (reference: string): Promise<string> => {
    const ref = parseVerseRef(reference);
    if (!ref) return "";
    if (!(await passageExists(ref))) return "";
    const verse = used < MAX_PER_TURN && source.ready ? (used++, await source.find(ref, AbortSignal.timeout(VERSE_MS))) : null;
    return verse ? `\u201c${speechInside(verse.quote_text)}\u201d (${referenceOf(ref)}, ${source.label}).` : `${referenceOf(ref)}.`;
  };

  return {
    async push(delta) {
      held += delta;
      let out = "";
      for (;;) {
        const at = held.search(/<\/?verse/);
        if (at < 0) {
          // Keep back only a tail that could be the start of a tag.
          let tail = Math.min(CLOSE.length - 1, held.length);
          while (tail > 0 && !OPEN.startsWith(held.slice(-tail)) && !CLOSE.startsWith(held.slice(-tail))) tail--;
          out += held.slice(0, held.length - tail);
          held = held.slice(held.length - tail);
          return out;
        }
        out += held.slice(0, at);
        held = held.slice(at);
        const tag = held.match(TAG);
        if (tag) {
          held = held.slice(tag[0].length);
          out += await say(tag[1]);
        } else if (held.includes(">") || held.length > TAG_LIMIT) {
          // Not a tag we can read: drop the tag alone and keep what he said after it.
          held = held.replace(BROKEN_TAG, "");
        } else return out;
      }
    },
    end() {
      const rest = held.replace(BROKEN_TAG, "");
      held = "";
      return rest;
    },
    searches: () => (source.searched ? used : 0),
  };
}
