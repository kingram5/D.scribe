import * as Sentry from "@sentry/nextjs";
import { analytics } from "@heycatch/sdk";
import { scrubEvent, scrubTransaction } from "./sentry-scrub";
import { trackersBlocked } from "./src/lib/gift-privacy";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: trackersBlocked() ? 0 : 0.1,
  enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,
  sendDefaultPii: false,
  beforeSend: scrubEvent,
  // A rate of 0 is not enough: the browser inherits the server's choice to trace
  // this visit. So on a gift page every trace is dropped here.
  beforeSendTransaction: (event) => (trackersBlocked() ? null : scrubTransaction(event)),
});

// HeyCatch (2026-09-10). This file is the app's client entry (Next loads it once,
// before hydration, on every page), so the SDK is initialised here at module
// scope exactly like Sentry above. Per https://heycatch.ai/agents.md: static
// import, no window guard, no once-flag (init is idempotent and a no-op during
// SSR), key inlined as a literal (a bad key does not throw, it logs [HeyCatch]
// and sends nothing), and no apiHost. Identity + business events live in
// src/lib/heycatch.ts; the CSP allowance is in next.config.ts.
// Not on a page whose address opens a gift: autocapture sends that address.
if (!trackersBlocked()) {
  analytics.init({
    projectKey: "hck_pk_RYdVY2TnfPu8AU-LHCxQFZni5hpjkzVH",
    install: { framework: "nextjs", frameworkVersion: "15", agent: "claude-code" },
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
