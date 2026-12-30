/**
 * What the writer is told next to a quote: the price of a search, the "check the
 * wording" note and the publisher credits. One shared piece for the generate and
 * outline screens, the interview and the exported book. No imports, so any
 * client screen can use it.
 */

/** Flat price of one quote search. Charged only when it shows something new. */
export const QUOTE_SEARCH_INK = 3;

export const WORDING_NOTE = "Check the wording before you print";

/** Translations whose wording comes from a web search, with the credit each publisher asks for. */
export const SEARCHED_TRANSLATIONS = {
  NLT: {
    name: "New Living Translation",
    credit: "Scripture quotations marked (NLT) are taken from the Holy Bible, New Living Translation, copyright © 1996, 2004, 2015 by Tyndale House Ministries. Used by permission. All rights reserved.",
  },
  NIV: {
    name: "New International Version",
    credit: "Scripture quotations marked (NIV) are taken from the Holy Bible, New International Version®, NIV®. Copyright © 1973, 1978, 1984, 2011 by Biblica, Inc.® Used by permission. All rights reserved worldwide.",
  },
} as const;
export type SearchedTranslation = keyof typeof SEARCHED_TRANSLATIONS;

export const isSearchedTranslation = (code: string | null | undefined): code is SearchedTranslation => code === "NLT" || code === "NIV";

/** Only verses copied from the Bible texts stored on the site need no second look. */
export function needsWordingNote(quote: { source_type: string; source_title: string }): boolean {
  return !(quote.source_type === "scripture" && /\((?:BSB|KJV)\)\s*$/.test(quote.source_title));
}

/** "John 3:16 (NLT)", "(John 3:16, NLT)" or "(John 3:16-17 NLT)". */
const LABELLED = /\d{1,3}:\d{1,3}(?:\s?[-\u2013]\s?\d{1,3})?[\s,;(]{1,3}(NLT|NIV|KJV|BSB)\b/g;

/** The translations named beside verses in a piece of text. */
export function labelledTranslations(text: string): string[] {
  return [...new Set([...text.matchAll(LABELLED)].map((m) => m[1]))];
}

/** Publisher credits owed for the verses in this text. Empty for KJV and BSB. */
export function scriptureCredits(text: string): string[] {
  const used = labelledTranslations(text);
  return (Object.keys(SEARCHED_TRANSLATIONS) as SearchedTranslation[])
    .filter((code) => used.includes(code) || text.includes(SEARCHED_TRANSLATIONS[code].name))
    .map((code) => SEARCHED_TRANSLATIONS[code].credit);
}
