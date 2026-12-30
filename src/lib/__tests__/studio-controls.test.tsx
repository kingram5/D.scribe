import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TranscribeButton from "@/components/upload/TranscribeButton";
import QuoteHeart from "@/components/ui/QuoteHeart";
import { ShelfFilters } from "@/components/dashboard/ShelfControls";

describe("transcription action", () => {
  const render = (props: Partial<React.ComponentProps<typeof TranscribeButton>>) =>
    renderToStaticMarkup(
      <TranscribeButton
        uploading={false}
        canInitialize={false}
        allDone={false}
        progressEntries={[]}
        uploadPercent={{}}
        onClick={() => {}}
        {...props}
      />,
    );

  it("preserves the empty, ready and finished actions", () => {
    expect(render({})).toContain("disabled");
    expect(render({ canInitialize: true })).not.toContain("disabled");
    const done = render({ allDone: true });
    expect(done).not.toContain("disabled");
    expect(done).toContain("View Transcripts");
  });

  it("shows what pages cost before the press, and which one is being read after it", () => {
    expect(render({ canInitialize: true, price: "3 pages, 3 Ink" })).toContain("Transcribe · 3 pages, 3 Ink →");
    expect(render({ canInitialize: true, uploading: true, progressEntries: [["a", "reading"]], readingPage: "page 4 of 12" })).toContain("Reading page 4 of 12");
  });

  it("reports only the current file's transfer and prevents duplicate submissions", () => {
    const html = render({
      uploading: true,
      canInitialize: true,
      progressEntries: [["a", "done"], ["b", "failed"], ["c", "uploading"]],
      uploadPercent: { a: 100, b: 72, c: 0 },
    });
    expect(html).toContain("disabled");
    expect(html).toContain("Uploading · 0%");
    expect(html).not.toContain("100%");
  });

  it.each([["preparing", "Preparing"], ["transcribing", "Transcribing"], ["fetching", "Importing"]])(
    "does not display stale percentages while %s", (stage, label) => {
      const html = render({ uploading: true, progressEntries: [["a", stage]], uploadPercent: { a: 100 } });
      expect(html).toContain(label);
      expect(html).not.toContain("100%");
    },
  );
});

it("keeps checked and unchecked quote controls independent on the same page", () => {
  const html = renderToStaticMarkup(<>
    <QuoteHeart checked onChange={() => {}} />
    <QuoteHeart checked={false} onChange={() => {}} />
  </>);
  const clips = Array.from(html.matchAll(/<clipPath id="([^"]+)"/g), ([, id]) => id);
  expect(new Set(clips).size).toBe(2);
  for (const id of clips) expect(html).toContain(`url(#${id})`);
  expect(html.match(/type="checkbox"/g)).toHaveLength(2);
  expect(html.match(/checked=""/g)).toHaveLength(1);
});

it("gives the active shelf filter the only tab stop", () => {
  const html = renderToStaticMarkup(
    <ShelfFilters filter="draft" counts={{ all: 3, draft: 2, complete: 1, in_progress: 0, erased: 0 }} onFilter={() => {}} />,
  );
  expect(html.match(/tabindex="0"/gi)).toHaveLength(1);
  expect(html).toMatch(/aria-selected="true"[^>]*tabindex="0"[^>]*>Draft/i);
});
