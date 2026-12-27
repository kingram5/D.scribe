import { describe, expect, it } from "vitest";
import { scrubEvent, scrubTransaction } from "../../../sentry-scrub";

const CODE = "ABCD-1234-EFGH";
const SESSION = "cs_live_a1B2c3D4";
const PAGE = `https://www.d-scribe.app/redeem?code=${CODE}`;

// Same shape as the trace read off the live site on 2026-12-26.
const trace = () => ({
  type: "transaction",
  transaction: `/redeem?code=${CODE}`,
  request: { url: PAGE, query_string: `code=${CODE}`, headers: { Referer: PAGE } },
  contexts: { trace: { op: "pageload", data: { "url.path": "/redeem", "url.full": PAGE, "url.query": `code=${CODE}` } } },
  spans: [
    { op: "browser.loadEvent", description: PAGE, start_timestamp: 12.5 },
    { op: "http.client", description: `GET https://api.stripe.com/v1/checkout/sessions/${SESSION}`, data: { "http.query": `session_id=${SESSION}` } },
  ],
});

describe("monitoring never receives a gift link", () => {
  it("cleans every address in a performance trace", () => {
    const out = scrubTransaction(trace());
    const text = JSON.stringify(out);
    expect(text).not.toContain(CODE);
    expect(text).not.toContain(SESSION);
    expect(out.contexts.trace.data["url.full"]).toBe("https://www.d-scribe.app/redeem");
    expect(out.spans[0]).toMatchObject({ op: "browser.loadEvent", start_timestamp: 12.5 });
  });

  it("cleans the page address an error carries along", () => {
    const { contexts, request, transaction } = trace();
    const text = JSON.stringify(scrubEvent({ contexts, request, transaction, tags: { url: PAGE } }));
    expect(text).not.toContain(CODE);
  });
});
