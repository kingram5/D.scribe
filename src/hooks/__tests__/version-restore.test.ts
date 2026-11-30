import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent } from "@/types";

// Same harness as editing-and-runner.test.ts: the real hook callbacks and refs
// with deterministic React state slots, so the stale-editor path is exercised
// end to end without a DOM.
const react = vi.hoisted(() => ({ slots: [] as unknown[], index: 0 }));
vi.mock("react", () => ({
  useState(initial: unknown) {
    const i = react.index++;
    if (!(i in react.slots)) react.slots[i] = initial;
    return [react.slots[i], (value: unknown) => { react.slots[i] = typeof value === "function" ? value(react.slots[i]) : value; }];
  },
  useRef(initial: unknown) {
    const i = react.index++;
    if (!(i in react.slots)) react.slots[i] = { current: initial };
    return react.slots[i];
  },
  useCallback: (fn: unknown) => fn,
}));
import { useChapterEdits } from "../useChapterEdits";
import { restoreChapterVersion } from "@/lib/version-restore";

function render<T>(callback: () => T) { react.index = 0; return callback(); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const row = (version: number, content: string, params: Record<string, unknown> = {}): ChapterContent => ({
  id: `row-${version}`, chapter_id: "one", content, word_count: content.split(/\s+/).length, generation_params: params,
  version, created_at: "2026-11-28T12:00:00Z", updated_at: "2026-11-28T12:00:00Z",
});
const restoredRow = row(7, "Older chapter text brought back.", { restored_from: 3 });

/** Routes requests by URL + method so each test can hold or fail one leg. */
function router(handlers: Partial<Record<"restore" | "latest" | "patch", () => Promise<Response> | Response>>) {
  return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.endsWith("/restore") && method === "POST") return Promise.resolve(handlers.restore ? handlers.restore() : Response.json(restoredRow));
    if (method === "PATCH") return Promise.resolve(handlers.patch ? handlers.patch() : Response.json(row(8, JSON.parse(String(init?.body)).content, { manual_edit: true })));
    if (method === "GET") return Promise.resolve(handlers.latest ? handlers.latest() : Response.json(restoredRow));
    return Promise.reject(new Error(`unexpected ${method} ${url}`));
  });
}

beforeEach(() => { react.slots = []; react.index = 0; });
afterEach(() => { vi.unstubAllGlobals(); });

describe("restore with unsaved edits on screen", () => {
  it("replaces the editor with the server's newest text and drops the stale draft for good", async () => {
    const fetcher = router({});
    vi.stubGlobal("fetch", fetcher);
    const onSaved = vi.fn();
    const useTestHook = () => useChapterEdits(onSaved);
    const edits = render(useTestHook);
    edits.loadChapter("one", "Saved text v6");
    edits.handleContentChange("Unsaved pre-restore edit");
    expect(render(useTestHook).saved).toBe(false);

    const onLatest = vi.fn();
    const result = await restoreChapterVersion({ chapterId: "one", version: 3, edits: render(useTestHook), onLatest, fetcher });
    expect(result).toEqual({ ok: true, latest: restoredRow });

    const after = render(useTestHook);
    expect(after.content).toBe(restoredRow.content);
    expect(after.saved).toBe(true);
    expect(after.dirty).toBe(false);
    expect(onLatest).toHaveBeenCalledExactlyOnceWith("one", restoredRow);

    // The pre-restore draft must not come back on a chapter switch...
    edits.loadChapter("two", "Other chapter");
    edits.loadChapter("one", restoredRow.content);
    expect(render(useTestHook).content).toBe(restoredRow.content);
    // ...nor be what the next save writes.
    edits.handleContentChange("A fresh edit after the restore");
    expect(await edits.saveContent()).toBe(true);
    const patches = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(JSON.parse(String(patches[0][1]!.body))).toEqual({ content: "A fresh edit after the restore" });
  });

  it("holds every save while the restore is in flight, so nothing lands on top of it", async () => {
    const pendingRestore = deferred<Response>();
    const fetcher = router({ restore: () => pendingRestore.promise });
    vi.stubGlobal("fetch", fetcher);
    const useTestHook = () => useChapterEdits(vi.fn());
    const edits = render(useTestHook);
    edits.loadChapter("one", "Saved text v6");
    edits.handleContentChange("Edit typed before the restore");

    const restoring = restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest: vi.fn(), fetcher });
    // e.g. a Magic Edit or rewrite finishing mid-restore calls saveContent().
    expect(await edits.saveContent()).toBe(false);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);

    pendingRestore.resolve(Response.json(restoredRow));
    expect((await restoring).ok).toBe(true);
    expect(render(useTestHook).content).toBe(restoredRow.content);
    // Released afterwards: a new edit saves normally.
    edits.handleContentChange("Later edit");
    expect(await edits.saveContent()).toBe(true);
  });

  it("refuses to start while a save is already in flight, and sends no restore", async () => {
    const pendingSave = deferred<Response>();
    const fetcher = router({ patch: () => pendingSave.promise });
    vi.stubGlobal("fetch", fetcher);
    const useTestHook = () => useChapterEdits(vi.fn());
    const edits = render(useTestHook);
    edits.loadChapter("one", "Saved text v6");
    edits.handleContentChange("Being saved");
    const saving = edits.saveContent();

    const result = await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest: vi.fn(), fetcher });
    expect(result.ok).toBe(false);
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/restore"))).toBe(false);

    pendingSave.resolve(Response.json(row(7, "Being saved", { manual_edit: true })));
    expect(await saving).toBe(true);
  });

  it("leaves the editor and its draft alone when the server refuses, then releases saves", async () => {
    const fetcher = router({ restore: () => Response.json({ error: "This chapter is being written right now. Restore once it finishes.", reason: "busy" }, { status: 409 }) });
    vi.stubGlobal("fetch", fetcher);
    const onLatest = vi.fn();
    const useTestHook = () => useChapterEdits(vi.fn());
    const edits = render(useTestHook);
    edits.loadChapter("one", "Saved text v6");
    edits.handleContentChange("Keep me");

    const result = await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest, fetcher });
    expect(result).toEqual({ ok: false, error: "This chapter is being written right now. Restore once it finishes." });
    expect(onLatest).not.toHaveBeenCalled();
    expect(render(useTestHook).content).toBe("Keep me");
    expect(render(useTestHook).saved).toBe(false);
    expect(await edits.saveContent()).toBe(true);
  });

  it("restores over an emptied page and leaves nothing unsaved behind", async () => {
    const fetcher = router({});
    vi.stubGlobal("fetch", fetcher);
    const useTestHook = () => useChapterEdits(vi.fn());
    const edits = render(useTestHook);
    edits.loadChapter("one", "Saved text v6");
    edits.handleContentChange("");
    expect(await edits.saveContent()).toBe(false); // empty text is never saved

    expect((await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest: vi.fn(), fetcher })).ok).toBe(true);
    expect(render(useTestHook).content).toBe(restoredRow.content);
    expect(render(useTestHook).saved).toBe(true);
    expect(render(useTestHook).dirty).toBe(false);
  });

  it("keeps another chapter's unsaved draft when restoring this one", async () => {
    const fetcher = router({});
    vi.stubGlobal("fetch", fetcher);
    const useTestHook = () => useChapterEdits(vi.fn());
    const edits = render(useTestHook);
    edits.loadChapter("two", "Two saved");
    edits.handleContentChange("Two unsaved");
    edits.loadChapter("one", "One saved");

    expect((await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest: vi.fn(), fetcher })).ok).toBe(true);
    expect(render(useTestHook).dirty).toBe(true);
    edits.loadChapter("two", "Two saved");
    expect(render(useTestHook).content).toBe("Two unsaved");
  });
});

describe("which text the editor ends up with", () => {
  it("prefers a newer server version over the restore reply", async () => {
    const newer = row(8, "Someone saved on top already.", { manual_edit: true });
    const fetcher = router({ latest: () => Response.json(newer) });
    const edits = render(() => useChapterEdits(vi.fn()));
    edits.loadChapter("one", "Saved text v6");
    const result = await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest: vi.fn(), fetcher });
    expect(result).toEqual({ ok: true, latest: newer });
    expect(render(() => useChapterEdits(vi.fn())).content).toBe(newer.content);
  });

  it.each([
    ["the re-read fails", () => new Response("", { status: 500 })],
    ["the re-read lags behind", () => Response.json(row(6, "Stale replica text"))],
  ])("falls back to the restored row when %s", async (_name, latest) => {
    const fetcher = router({ latest });
    const onLatest = vi.fn();
    const edits = render(() => useChapterEdits(vi.fn()));
    edits.loadChapter("one", "Saved text v6");
    const result = await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest, fetcher });
    expect(result).toEqual({ ok: true, latest: restoredRow });
    // The new version number reaches the page, so the Voice-Match badge (keyed
    // on version) drops the old scores.
    expect(onLatest.mock.calls[0][1].version).toBe(7);
  });

  it("does not claim success or failure when the request itself dies", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("Offline"));
    const edits = render(() => useChapterEdits(vi.fn()));
    edits.loadChapter("one", "Saved text v6");
    const result = await restoreChapterVersion({ chapterId: "one", version: 3, edits, onLatest: vi.fn(), fetcher });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/couldn't be confirmed/);
  });
});
