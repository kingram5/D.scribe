import Link from "next/link";
import type { FoundingOffer } from "@/lib/founding-offer";

// The pricing link under the home hero. While the Founding 100 offer is on it
// names the founding price; otherwise it is exactly the old "See pricing" link.
export default function HeroPriceLink({ founding }: { founding?: FoundingOffer | null }) {
  if (!founding) {
    return <Link href="/pricing" className="lv2-price-link lv2-hero-price">See pricing &rarr;</Link>;
  }
  return (
    <Link href="/pricing" className="lv2-price-link lv2-hero-price">
      Founding price:&nbsp;<b style={{ color: "#F9F7F2" }}>${founding.price}/mo for life</b> &rarr;
    </Link>
  );
}
