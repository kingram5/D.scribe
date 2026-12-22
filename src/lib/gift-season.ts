// Christmas wording on /gift (Kyle 2026-12-22, tg 17283). Pure: pass the time in
// from inside the page function, never from a module-level constant, or the
// Christmas copy would stay up after the day has passed.

/** Dec 25, 2026, 11:59:59pm Pacific is the last moment "Still in time for Christmas" is true. */
export const CHRISTMAS_COPY_ENDS = Date.UTC(2026, 11, 26, 8, 0, 0);

/** Scheduling an email "for Christmas morning" stops being possible at 7am Eastern on the day. */
export const CHRISTMAS_MORNING_ENDS = Date.UTC(2026, 11, 25, 12, 0, 0);

export type GiftSeasonCopy = {
  eyebrow: string;
  /** Under the price. */
  arrival: string;
  /** How they can hand it over. */
  handOver: string;
  /** The printed card, in the "what you get" list. */
  printRow: string;
  arriveQuestion: string;
  closing: string;
};

const YOURS = "the code and a printable card are yours the minute you pay.";

export function giftSeasonCopy(now: number = Date.now()): GiftSeasonCopy {
  const christmas = now < CHRISTMAS_COPY_ENDS;
  return {
    eyebrow: christmas ? "A last-minute Christmas gift, no shipping" : "A gift for the family storyteller",
    arrival: `${christmas ? "Still in time for Christmas. " : ""}No shipping: ${YOURS}`,
    handOver:
      now < CHRISTMAS_MORNING_ENDS
        ? "Print the card tonight, text it, or schedule the email for Christmas morning."
        : "Print the card, text it, or pick a day and time for the email.",
    printRow: christmas ? "A fold-in-half card to print and put under the tree." : "A fold-in-half card to print and hand over.",
    arriveQuestion: christmas ? "Will it arrive in time?" : "How soon do I get it?",
    closing: christmas ? "Give it tonight. Hand it over on Christmas." : "Give it tonight. Hand it over when you\u2019re ready.",
  };
}
