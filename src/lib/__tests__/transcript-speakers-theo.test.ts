/**
 * Saving speaker labels on a brainstorm transcript must not drop T.H.E.O.'s
 * entry: the panel's re-save and the transcript page's paragraph move both
 * post the map back, and an unlabeled speaker is read as the author.
 */

import { describe, it, expect, vi } from "vitest";
import { fakeDb, type FakeQuery } from "./helpers/fake-db";
import { BRAINSTORM_SPEAKER_MAP, labelOf, type SpeakerMap } from "../speakers";
import { BRAINSTORM_LEGACY, BRAINSTORM_MESSAGES, brainstormTranscript, LEGACY_BRAINSTORM_MAP } from "./helpers/theo-fixtures";

const state = vi.hoisted(() => ({ tx: null as unknown, saved: null as null | { speaker_map: SpeakerMap } }));

vi.mock("@/lib/auth", () => ({ requireAuth: async () => ({ user: { id: "u1" }, error: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true, retryAfterMs: 0 }) }));
vi.mock("next/server", () => ({ NextResponse: { json: (body: unknown, init?: { status?: number }) => new Response(JSON.stringify(body), { status: init?.status ?? 200 }) } }));
vi.mock("@/lib/supabase", () => ({
  createServerClient: () => fakeDb({
    transcripts: (q: FakeQuery) => {
      if (q.op === "update") { state.saved = q.payload as { speaker_map: SpeakerMap }; return null; }
      return state.tx;
    },
    projects: () => ({ id: "p1" }),
  }).db,
}));

async function save(tx: unknown, speaker_map: Record<string, unknown>) {
  state.tx = { ...(tx as object), project_id: "p1" };
  state.saved = null;
  const { POST } = await import("@/app/api/transcript-speakers/route");
  const res = await POST(new Request("http://x/api/transcript-speakers", { method: "POST", body: JSON.stringify({ transcript_id: "tx", speaker_map }) }) as never);
  expect(res.status).toBe(200);
  return state.saved!.speaker_map;
}

describe("transcript-speakers keeps T.H.E.O.", () => {
  const NEW = brainstormTranscript("tx-new", BRAINSTORM_MESSAGES, BRAINSTORM_SPEAKER_MAP);

  it("the new panel's interviewer entry keeps the stored label", async () => {
    const map = await save(NEW, { Author: { role: "author" }, Interviewer: { role: "interviewer" } });
    expect(map.Interviewer).toEqual(BRAINSTORM_SPEAKER_MAP.Interviewer);
  });

  it("a paragraph move posting the stored map back keeps him (new and old shapes)", async () => {
    expect((await save(NEW, NEW.speaker_map!)).Interviewer).toEqual(BRAINSTORM_SPEAKER_MAP.Interviewer);
    expect((await save(BRAINSTORM_LEGACY, LEGACY_BRAINSTORM_MAP)).Interviewer).toEqual(LEGACY_BRAINSTORM_MAP.Interviewer);
  });

  it("a renamed or blank 'someone else' for his key still keeps him the interviewer", async () => {
    const map = await save(BRAINSTORM_LEGACY, { Author: { role: "author" }, Interviewer: { role: "other", name: "Theo" } });
    expect(labelOf({ speaker_map: map }, "Interviewer")?.role).toBe("interviewer");
  });

  it("the author can still claim those lines as their own", async () => {
    const map = await save(NEW, { Author: { role: "author" }, Interviewer: { role: "author" } });
    expect(map.Interviewer).toEqual({ role: "author" });
  });

  it("nobody else can be given the interviewer role", async () => {
    const tx = { full_text: "a b", segments: [{ start: 0, end: 1, text: "a", speaker: "Speaker 0" }, { start: 1, end: 2, text: "b", speaker: "Speaker 1" }], speaker_map: null };
    const map = await save(tx, { "Speaker 0": { role: "author" }, "Speaker 1": { role: "interviewer" } });
    expect(map["Speaker 1"]).toBeUndefined();
  });
});
