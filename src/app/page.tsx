import type { Metadata } from "next";
import LandingPage from "@/app/landing-v2/page";
import { LandingDataProvider } from "@/components/landing/LandingDataContext";
import { faqSchema as buildFaqSchema } from "@/components/landing/faq";
import { getLandingData } from "@/lib/landing-data";
import FoundingBar from "@/components/founding/FoundingBar";
import { foundingOfferForPage } from "@/lib/founding";
import { SITE_URL } from "@/lib/site";
import { APP_ID, graph, jsonLd, softwareApplicationNode, webPageNode } from "@/lib/structured-data";

// Server data for the landing page refreshes hourly (founder headshot presence,
// and from HeyCatch item 3 the live usage count).
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "D.scribe — Turn Your Voice Into a Published Book with AI",
  description: "D.scribe turns your voice recordings into a fully structured manuscript. Coaches, pastors, and speakers publish their books in days — not years.",
  alternates: {
    canonical: SITE_URL,
  },
  openGraph: {
    title: "D.scribe — Turn Your Voice Into a Published Book with AI",
    description: "Upload any audio, set your structure, and watch AI write your manuscript chapter by chapter — in your voice.",
    url: SITE_URL,
    siteName: "D.scribe",
    type: "website",
  },
  // og:image / twitter:image come from ./opengraph-image.tsx and ./twitter-image.tsx (HeyCatch item 7).
  twitter: {
    card: "summary_large_image",
    title: "D.scribe — Turn Your Voice Into a Published Book with AI",
    description: "Upload any audio, set your structure, and watch AI write your manuscript chapter by chapter — in your voice.",
  },
};

// Organization + WebSite come from the root layout (src/lib/structured-data.ts);
// this page adds itself and the product, linked to them by @id.
const pageGraph = graph(
  webPageNode({
    path: "/",
    name: "D.scribe — Turn Your Voice Into a Published Book with AI",
    description: "Upload audio, transcribe, and generate your book manuscript with AI",
    about: APP_ID,
  }),
  softwareApplicationNode(),
);

// FAQPage JSON-LD is built from the same list the page renders (HeyCatch item 8).
const faqSchema = buildFaqSchema();

// Founding 100 (src/lib/founding.ts): off = null, nothing renders and the page
// keeps its hourly schedule. On = the bar is fixed above the (fixed) nav, the
// nav moves down by its height, and the hero link names the founding price;
// the page then regenerates every 60 s so the seat count stays current.
export default async function Page() {
  const [landingData, founding] = await Promise.all([getLandingData(), foundingOfferForPage()]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(pageGraph)} />
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(faqSchema)} />
      <FoundingBar offer={founding} fixed />
      <LandingDataProvider value={founding ? { ...landingData, founding } : landingData}>
        <LandingPage />
      </LandingDataProvider>
    </>
  );
}
