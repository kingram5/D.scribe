/**
 * What writing prayers costs. THE RULE IS PROPOSED, NOT RULED (SLICE-B.md): it lives
 * here and nowhere else, so changing the price is changing this file.
 *
 * - The author's own words: free, always. No model is called.
 * - Improved and written: one hold and one charge per BATCH (up to 8 prayers), never
 *   per prayer. The hold is today's for writing a chapter; the charge is what the
 *   call used, on the usual meter.
 * - Only prayers that were saved are charged for (save_entry_texts in 039).
 */
import type { InkOperation } from "@/lib/ink";

export const ENTRY_WRITE_OP: InkOperation = "generate";

/** Estimates, not measured yet: what a batch carries besides the prayers, and tokens per word. */
const SHARED_IN = 3000;
const TOKENS_PER_WORD = 1.35;
const REST_PER_ENTRY = 40;

/** Expected Ink for batches of prayers of about these lengths, as a range to show before the button is pressed. */
export function expectedInk(batches: { words: number; own: number }[][], v2: boolean): { low: number; high: number } {
  let ink = 0;
  for (const batch of batches) {
    const input = SHARED_IN + batch.reduce((n, e) => n + e.own * TOKENS_PER_WORD + REST_PER_ENTRY, 0);
    const output = batch.reduce((n, e) => n + e.words * TOKENS_PER_WORD + REST_PER_ENTRY, 0);
    // Meter v2: Sonnet's $3 and $15 a million tokens, 102 Ink a dollar. The old meter: 1 Ink per 1,000 tokens.
    ink += v2 ? ((input * 3 + output * 15) / 1e6) * 102 : (input + output) / 1000;
  }
  return { low: Math.max(batches.length ? 1 : 0, Math.floor(ink * 0.75)), high: Math.ceil(ink * 1.35) };
}
