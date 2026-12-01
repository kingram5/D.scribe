// Carry leftover free-trial Ink into a new subscription (Kyle 2026-12-01).
//
// A new account starts with 10 free Ink (ink_balances.ink_balance default,
// migration 004). Activating a paid plan used to overwrite ink_balance with the
// plan allotment, so unspent trial Ink vanished (a Founding member who paid
// with 10 unused Ink landed on 1,500, not 1,510). Now the unspent trial Ink
// moves to topup_ink ("extra" Ink) on the first paid activation: it shows on
// the meter as "+N extra", is spent after the monthly allotment, and survives
// the no-rollover monthly refill, which only rewrites ink_balance.
//
// Only a row still on the free tier carries, capped at the trial grant, so a
// plan change, a re-subscribe after cancel (ink_balance is zeroed on cancel) or
// a comp partner never carries. The write is a compare-and-set on the values
// just read, so two webhooks racing for the same activation carry once. It
// never throws: the paid plan must activate even if this bookkeeping fails.

/** The free-trial grant every new account starts with (migration 004 default). */
export const FREE_TRIAL_INK = 10;

export type InkRowLike = {
  tier?: string | null;
  ink_balance?: number | string | null;
  topup_ink?: number | string | null;
} | null | undefined;

/** How much trial Ink carries for this row: 0 unless it is a free-tier row with unspent Ink, capped at the trial grant. */
export function freeInkCarry(row: InkRowLike): number {
  if (!row || row.tier !== "free") return 0;
  const n = Number(row.ink_balance);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, FREE_TRIAL_INK);
}

// The slice of the Supabase client this needs: from(table) with the usual
// select/update query builders. Loosely typed so tests can pass a small fake.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CarryClient = { from(table: string): any };

/**
 * Move unspent trial Ink to topup_ink before the plan activates. Returns the
 * amount carried (0 when nothing applies, another webhook already did it, or
 * anything failed).
 */
export async function carryFreeInk(supabase: CarryClient, userId: string): Promise<number> {
  try {
    const { data: row, error } = await supabase
      .from("ink_balances")
      .select("tier, ink_balance, topup_ink")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !row) return 0;
    const carry = freeInkCarry(row);
    if (carry <= 0) return 0;

    const topup = Number(row.topup_ink ?? 0);
    const res = await supabase
      .from("ink_balances")
      .update({ topup_ink: (Number.isFinite(topup) ? topup : 0) + carry, ink_balance: 0 })
      .eq("user_id", userId)
      .eq("tier", "free")
      .eq("ink_balance", row.ink_balance)
      .eq("topup_ink", row.topup_ink)
      .select("user_id");
    if (res.error || !Array.isArray(res.data) || res.data.length === 0) return 0;
    return carry;
  } catch {
    return 0;
  }
}
