import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import { LegalShell, H2, H3, P, UL, Strong } from "../LegalShell";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "D.scribe Privacy Policy — what information we collect, how we use it, who we share it with, and the choices you have.",
  robots: { index: true, follow: true },
  alternates: { canonical: `${SITE_URL}/legal/privacy` },
};

const LAST_UPDATED = "December 3, 2026";

export default function PrivacyPolicyPage() {
  return (
    <LegalShell
      title="Privacy Policy"
      subtitle="What we collect, how we use it, who we share it with, and your choices."
      lastUpdated={LAST_UPDATED}
      currentPath="/legal/privacy"
    >
      <H2>1. Who we are</H2>
      <P>
        D.scribe (&quot;D.scribe&quot;, &quot;we&quot;, &quot;us&quot;) is a voice-to-manuscript service operated by Kyle
        Ingram, an individual proprietor based in Dallas, Texas, United States. Questions and requests about this
        policy go to <Strong>kyle@d-scribe.app</Strong>.
      </P>
      <P>
        This policy explains what information D.scribe collects, how we use it, who we share it with, and the
        choices you have. It applies to d-scribe.app and every feature inside the product.
      </P>

      <H2>2. Information we collect</H2>
      <H3>Information you give us</H3>
      <UL
        items={[
          "Account details: your email address, and your name and profile picture if you sign in with Google.",
          "Your content: audio you record or upload, links you submit for transcription, transcripts, brainstorm conversations with T.H.E.O, notes, outlines, generated chapters, and the edits you make to them.",
          "Choices about your project, such as the target reader you pick and whether you list a project publicly.",
          "Support messages and feedback you send us.",
          "Consent choices for cookies and marketing.",
          "How you found D.scribe: the answer you pick to \"How did you hear about D.scribe?\" when you first sign in, plus how your first visit arrived (the page you landed on, the site that linked to you, and any campaign tags in that link). We store it with your account and use it only to understand how people find D.scribe; if you decline analytics in the cookie banner, we don't record your first visit and clear anything already saved on your device.",
        ]}
      />
      <H3>Information created while you use the service</H3>
      <UL
        items={[
          "Usage and metering: which features you run, how much Ink and voice time each one uses, and your balance.",
          "Editing signals: how you change generated text, so the editor can learn your style within your own account (Editorial Memory and Voice-Match).",
          "Technical data: IP address, browser and device type, pages visited, timestamps, and error reports.",
          "Anonymous visit counts: the first time a browser visits, it tells us what kind of site sent it (for example Instagram, Google, or an AI assistant). This happens as that first page loads, before you have answered the cookie banner. We keep only a daily count per kind of site, with no IP address, account, or anything else that identifies you. If you have already declined analytics, nothing is sent.",
        ]}
      />
      <H3>Information from other services</H3>
      <UL
        items={[
          "Google, if you sign in with Google or connect Google Drive for export.",
          "Stripe, our payment processor: customer and subscription identifiers, plan, and payment status. We never see or store your full card number.",
          "ChatGPT, if you use the D.scribe app inside ChatGPT: only the text you choose to share with the app (for example a transcript, notes, or an outline), plus an anonymized ChatGPT user id we use only for rate limiting.",
        ]}
      />
      <H3>AI assistants (ChatGPT app)</H3>
      <P>
        You can connect an AI assistant to D.scribe. Today that is ChatGPT. When you ask it to, the assistant can send
        D.scribe text to add to one of your books: an exchange from your chat, notes, or things the assistant remembers
        about you and your life. We receive only the text the assistant sends in that request, plus the title and type
        it gives it. We do not read your other conversations, your assistant&apos;s memory or your profile. Text you save
        this way is stored in the book you chose, like the transcript of a recording, until you delete it or the book or
        your account. We use it to help you build that book. We do not use it to learn your writing voice, because the
        wording is the assistant&apos;s, not yours. It is sent to our AI providers only when you run a step that uses it in
        D.scribe, such as Analyze, writing a chapter or a T.H.E.O. interview, under the same terms as your recordings.
        Unsaved plan previews and the material they cite are deleted after 48 hours. Plans you save become D.scribe
        projects in your account. You can disconnect an assistant anytime in Settings → Connected apps; what it already
        saved stays in your account until you delete it.
      </P>

      <H2>3. How we use information</H2>
      <UL
        items={[
          "to run the service: transcribe your audio, analyze it, build outlines, draft chapters, and let you edit and export them;",
          "to personalize output to your voice, using only your own recordings and edits;",
          "to sign you in, keep your session secure, and protect against abuse (rate limits, fraud checks);",
          "to meter usage, bill for paid plans and top-ups, and send receipts;",
          "to send account and service messages, such as sign-in links, billing notices, and changes to these terms;",
          "to fix bugs and understand how the product is used;",
          "to comply with the law.",
        ]}
      />
      <P>We do not sell your personal information or your content, and we do not use your content to train AI models.</P>

      <H2>4. AI disclosure: how your content is processed</H2>
      <P>
        D.scribe is built on artificial intelligence. Transcripts, analyses, outlines, and chapters are generated by
        AI models from your recordings and instructions, then shaped by your edits. AI output can be wrong,
        incomplete, or unsuitable. You are the author: review everything before you publish it.
      </P>
      <P>To do this work we send parts of your content to specialist providers:</P>
      <UL
        items={[
          <><Strong>Anthropic (Claude)</Strong> writes and rewrites text from your transcripts and outlines. Under the API terms we use, Anthropic does not train its models on this content.</>,
          <><Strong>Deepgram</Strong> transcribes your audio. We have opted out of Deepgram&apos;s Model Improvement Program, so your recordings are not used to improve their models.</>,
          <><Strong>ElevenLabs</Strong> turns T.H.E.O&apos;s replies into speech during voice brainstorms. Only the text to be spoken is sent.</>,
          <><Strong>Web research providers</Strong> (Tavily, Brave Search, Supadata) receive only the search queries T.H.E.O forms during brainstorm research, never your recordings.</>,
        ]}
      />
      <P>
        Each provider processes data only to deliver its service to us, under its own security and retention
        terms. We keep this list current and will update it here when a provider changes.
      </P>

      <H2>5. Service providers (subprocessors)</H2>
      <UL
        items={[
          <><Strong>Vercel</Strong> — hosting and delivery of the application, and Vercel Web Analytics (cookieless page-view counts), which starts with the first page you open and stops once you decline analytics</>,
          <><Strong>Supabase</Strong> — database and sign-in (servers in the United States)</>,
          <><Strong>Cloudflare R2</Strong> — private storage for your audio files, served through short-lived signed links</>,
          <><Strong>Anthropic, Deepgram, ElevenLabs, Tavily, Brave Search, Supadata</Strong> — AI and research processing described in section 4</>,
          <><Strong>Stripe</Strong> — payments, subscriptions, and invoices</>,
          <><Strong>Sentry</Strong> — error monitoring</>,
          <><Strong>Google</Strong> — sign-in with Google, and Google Drive export if you choose to connect it</>,
          <><Strong>TikTok, LinkedIn and Meta (Facebook/Instagram)</Strong> — advertising measurement pixels, loaded only if you accept marketing cookies</>,
        ]}
      />

      <H2>6. Cookies and similar technologies</H2>
      <P>
        We use strictly necessary cookies to keep you signed in and to remember your cookie choice. Marketing pixels
        from TikTok, LinkedIn and Meta load only after you click Accept in the cookie banner; you can change that choice
        at any time by clearing your browser&apos;s site data for d-scribe.app, which shows the banner again.
        Vercel Web Analytics counts page views without cookies from the first page you open, before you answer the
        banner; it stops once you decline analytics, and our one-time anonymous visit count is not sent if you
        already have.
      </P>

      <H2>7. When we share information</H2>
      <UL
        items={[
          "with the service providers in sections 4 and 5, only as needed to run D.scribe;",
          "with Google Drive, only when you press Export to Drive on a project you own;",
          "with ChatGPT, only when you use the D.scribe app there: the plan previews and project summaries you ask it for;",
          "on the public Discover page, only for projects you have chosen to list publicly, and only the title, description, audience, excerpt, and author name you set;",
          "when the law requires it, or to protect the rights, safety, and property of D.scribe, our users, or others;",
          "with a successor if the business is sold or reorganized, under this same policy;",
          "otherwise only at your direction or with your consent.",
        ]}
      />

      <H2>8. How long we keep information</H2>
      <UL
        items={[
          "Your projects, transcripts, chapters, and audio stay in your account until you delete the project or the account.",
          "Deleting a project removes its audio from storage. Deleting your account removes your projects, audio, transcripts, and profile, and cancels any subscription.",
          "After account deletion we keep a one-way hash of your email address so free starter Ink cannot be claimed twice. The hash cannot be turned back into your email.",
          "Plan previews created through the D.scribe app in ChatGPT, and the shared text inside them, are deleted 48 hours after creation unless you save them.",
          "Stripe keeps billing records for as long as tax and payment rules require.",
          "Error reports and server logs are kept for up to 90 days.",
          "Copies may persist in provider backups for a limited period after deletion before they are overwritten.",
        ]}
      />

      <H2>9. Your choices and rights</H2>
      <UL
        items={[
          "Export: download any project as PDF or DOCX, or send it to Google Drive, at any time.",
          "Delete: remove a project from its page, or delete your whole account from Settings → Delete account. Deletion is immediate and cannot be undone.",
          "Marketing cookies: decline them in the banner, or clear site data to be asked again.",
          "Google Drive: disconnect D.scribe at any time from your Google Account permissions page.",
          "ChatGPT: disconnect the D.scribe app at any time in Settings → Connected apps. Access stops immediately.",
        ]}
      />
      <P>
        Depending on where you live, you may also have the right to access, correct, or delete your personal
        information, to receive a copy of it, to object to or restrict certain processing, to withdraw consent, and
        to appeal a decision we make about a request. Email <Strong>kyle@d-scribe.app</Strong> from the address on
        your account and we will respond within 30 days. We will not treat you differently for exercising a right.
      </P>

      <H2>10. International users</H2>
      <P>
        D.scribe is operated from the United States and your information is processed there. If you use the service
        from the European Economic Area, the United Kingdom, or elsewhere, your information is transferred to the
        United States. Our providers rely on recognized transfer mechanisms such as the EU-U.S. Data Privacy
        Framework and standard contractual clauses.
      </P>

      <H2>11. Children</H2>
      <P>
        D.scribe is for adults. You must be 18 or older to use it, and we do not knowingly collect information from
        anyone under 18. If you believe a minor has created an account, email us and we will delete it.
      </P>

      <H2>12. Security</H2>
      <P>
        Traffic is encrypted in transit. Audio lives in private storage reachable only through short-lived signed
        links. Database access is scoped to your own account, deleted-account records are hashed, and every AI and
        sign-in endpoint is rate limited. No system is perfectly secure; if you find a problem, please tell us at
        <Strong> kyle@d-scribe.app</Strong> so we can fix it.
      </P>

      <H2>13. Changes to this policy</H2>
      <P>
        When we make material changes we will post the new version here with a new date and, for significant
        changes, tell you by email or in the product before they take effect.
      </P>

      <H2>14. Contact</H2>
      <P>
        Kyle Ingram, D.scribe, Dallas, Texas, United States. <Strong>kyle@d-scribe.app</Strong>.
      </P>
    </LegalShell>
  );
}
