// A made-up gift for looking at the card, the chooser and the print page on a
// Vercel preview (or locally) without buying one: no database, no Stripe, no
// email. Never available on production.

export const SAMPLE_GIFT = {
  code: "7KQ2M9XHTR4C",
  status: "paid" as const,
  to_name: "Harold",
  from_name: "Tom and Ellie",
  message: null as string | null,
};

export function giftSampleAllowed(): boolean {
  return process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development";
}
