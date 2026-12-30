// The browser's half of reading pages: what is sent, what is sent again, and what the writer is told.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const drawn = vi.hoisted(() => ({ blank: [] as number[] }));
// Stands in for the PDF reader: hands over each page asked for, until told to stop.
vi.mock("@/lib/documents/pdf", () => ({
  drawPdfPages: async (_: Uint8Array, pages: number[], use: (page: number, picture: Blob | null) => Promise<boolean>) => {
    for (const p of pages) if (!(await use(p, drawn.blank.includes(p) ? null : new Blob(["picture"])))) return;
  },
}));

import { pagePrice, pageRanges, pageWork, photosInOrder, textPagesMessage, readPages, shortOfInk, type PageWork } from "@/lib/documents/read-pages";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fetched = vi.fn();
const sent = () => fetched.mock.calls.map(([, init]) => JSON.parse(init.body) as { page: number; picture: string | null; blank: number[] });
const scan = (n: number): PageWork => { const pages = Array.from({ length: n }, (_, i) => i + 1); return { id: "f".repeat(64), pages, left: pages }; };
const file = new File(["pdf"], "journal.pdf");
const read = async (work: PageWork, onPage = () => {}) => {
  const done = readPages("p1", file, work, onPage);
  await vi.runAllTimersAsync();
  return done;
};

beforeEach(() => { drawn.blank = []; fetched.mockReset().mockImplementation(async () => reply(201, { status: "read" })); vi.stubGlobal("fetch", fetched); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("reading pages", () => {
  it("sends each page once, in order, and counts them off", async () => {
    const work = scan(3);
    const onPage = vi.fn();
    expect(await read(work, onPage)).toEqual({ error: "", blank: [] });
    expect(sent().map((b) => b.page)).toEqual([1, 2, 3]);
    expect(onPage.mock.calls).toEqual([[0, 3], [1, 3], [2, 3]]);
  });

  it("sends a page again after a dropped connection, once", async () => {
    fetched.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await read(scan(1))).error).toBe("");
    expect(sent().map((b) => b.page)).toEqual([1, 1]);
  });

  it("skips a page it can't read and goes on to the rest", async () => {
    fetched.mockImplementation(async (_: string, init: RequestInit) => JSON.parse(init.body as string).page === 2 ? reply(422, { error: "We couldn't read this page. You weren't charged." }) : reply(201, { status: "read" }));
    const work = scan(3);
    expect((await read(work)).error).toBe("2 of 3 pages read and saved. Page 2: We couldn't read this page. You weren't charged. Press Transcribe to read the rest. You won't pay again for pages already read.");
    expect(work.left).toEqual([2]);
  });

  it("stops at once when the Ink runs out, and only asks for the rest next time", async () => {
    fetched.mockImplementation(async (_: string, init: RequestInit) => JSON.parse(init.body as string).page === 13 ? reply(402, { error: "Not enough Ink." }) : reply(201, { status: "read" }));
    const work = scan(30);
    expect((await read(work)).error).toBe("12 of 30 pages read and saved. Not enough Ink. Press Transcribe to read the rest. You won't pay again for pages already read.");
    expect(fetched).toHaveBeenCalledTimes(13);
    fetched.mockReset().mockImplementation(async () => reply(201, { status: "read" }));
    await read(work);
    expect(sent().map((b) => b.page)).toEqual(Array.from({ length: 18 }, (_, i) => i + 13));
  });

  it("an empty page goes without a picture, and later pages carry it along", async () => {
    drawn.blank = [1];
    fetched.mockImplementation(async (_: string, init: RequestInit) => reply(200, { status: JSON.parse(init.body as string).picture ? "read" : "blank" }));
    expect(await read(scan(2))).toEqual({ error: "", blank: [1] });
    expect(sent().map((b) => [b.picture === null, b.blank])).toEqual([[true, []], [false, [1]]]);
  });
});

describe("photos picked together", () => {
  const names = (tapped: boolean, ...list: string[]) => photosInOrder(list.map((name) => ({ name })), (f) => /jpg$/i.test(f.name), tapped).map((f) => f.name);
  it("keep the order they were tapped on a phone", () => {
    expect(names(true, "IMG_3.jpg", "IMG_1.jpg")).toEqual(["IMG_3.jpg", "IMG_1.jpg"]);
  });
  it("go by name on a computer, and other files stay where they are", () => {
    expect(names(false, "IMG_10.jpg", "notes.docx", "IMG_9.JPG", "IMG_1.jpg")).toEqual(["IMG_1.jpg", "notes.docx", "IMG_9.JPG", "IMG_10.jpg"]);
  });
});

describe("pages that are mostly a picture but carry text", () => {
  it("names the pages, says the text is used, and prices the other way", () => {
    expect(pageRanges([2, 5, 6, 7, 9, 12, 13])).toBe("2, 5 to 7, 9, 12, 13");
    expect(textPagesMessage({ pages: [2], canRead: true, reading: false })).toEqual({
      text: "Page 2 is mostly a picture with some text already there. We use that text, free. Any handwriting on it is left out.",
      button: "Read this page instead, 1 Ink",
    });
    expect(textPagesMessage({ pages: [2, 3], canRead: true, reading: true })).toEqual({ text: "T.H.E.O. will read pages 2, 3 from the pictures, in place of the text already there.", button: "Use the text already there, free" });
    expect(textPagesMessage({ pages: Array.from({ length: 60 }, (_, i) => i + 1), canRead: false, reading: false })).toEqual({ text: expect.stringContaining("up to 50 picture pages"), button: "" });
    expect(textPagesMessage({ pages: [], uncheckedFrom: 90, canRead: false, reading: false }).text).toContain("from 90 on");
  });
});

describe("before anything is spent", () => {
  it("names the pages and the price", () => {
    expect([pagePrice(1), pagePrice(3)]).toEqual(["1 page, 1 Ink", "3 pages, 3 Ink"]);
  });

  it("counts both kinds of Ink, and says so when there isn't enough", async () => {
    fetched.mockImplementation(async () => reply(200, { balance: 1.5, topup_ink: 0.75 }));
    expect(await shortOfInk(2)).toBeNull();
    expect(await shortOfInk(3)).toBe("Reading these 3 pages takes 3 Ink and you have 2.25. Nothing was read or charged. Add Ink, or remove some files.");
    fetched.mockImplementation(async () => reply(500, {}));
    expect(await shortOfInk(1)).toContain("nothing was read");
  });

  it("prices only the pages not read before", async () => {
    fetched.mockImplementation(async () => reply(200, { read: [1, 2], blank: [4], pages: null }));
    expect(await pageWork("p1", scan(5))).toMatchObject({ left: [3, 5], kept: false });
    // Already in the book: the pages settled then are the ones that count.
    fetched.mockImplementation(async () => reply(200, { read: [2], blank: [], pages: [2, 3] }));
    expect(await pageWork("p1", scan(5))).toMatchObject({ pages: [2, 3], left: [3], kept: true });
  });
});
