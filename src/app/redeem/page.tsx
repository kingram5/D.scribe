import type { Metadata } from "next";
import Link from "next/link";
import { getUser } from "@/lib/auth";
import { RedeemForm } from "@/components/gift/RedeemForm";
import { GIFT_BOOKS, GIFT_DAYS, GIFT_INK, formatGiftCode, normalizeGiftCode } from "@/lib/gift-rules";

// Where a gift recipient lands. Public on purpose: a signed-out visitor sees the
// gift and a sign-in button that brings them straight back here with the code.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Redeem your D.scribe gift",
  robots: { index: false, follow: false },
};

const serif = "var(--font-playfair), var(--font-lora), serif";
const sans = "var(--font-inter), var(--font-manrope), sans-serif";

export default async function RedeemPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const normalized = normalizeGiftCode(code);
  const initial = normalized ? formatGiftCode(normalized) : typeof code === "string" ? code.slice(0, 40) : "";
  const user = await getUser();

  return (
    <main style={{ minHeight: "100dvh", backgroundColor: "#2C2419", color: "#F9F7F2", padding: "72px 20px 96px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <Link href="/" style={{ fontFamily: serif, fontStyle: "italic", fontSize: 22, color: "#F9F7F2", textDecoration: "none" }}>
          <span style={{ color: "#C17A47" }}>D.</span> scribe
        </Link>
        <h1 style={{ fontFamily: serif, fontWeight: 400, fontStyle: "italic", fontSize: "clamp(32px, 5vw, 46px)", lineHeight: 1.1, margin: "48px 0 0" }}>
          Someone believes you have a book in you.
        </h1>
        <p style={{ fontFamily: sans, fontSize: 16, lineHeight: 1.6, color: "#C8C0B4", marginTop: 16 }}>
          Your gift is {GIFT_DAYS} days of D.scribe Premium, starting today: {GIFT_INK.toLocaleString("en-US")} Ink, enough for {GIFT_BOOKS},
          plus voice. No card needed. Nothing charges you unless you choose to keep going after the {GIFT_DAYS} days.
        </p>
        <RedeemForm initialCode={initial} signedIn={Boolean(user)} email={user?.email ?? null} />
      </div>
    </main>
  );
}
