import { describe, expect, it } from "vitest";
import { recordingLabel } from "@/lib/recording-label";

describe("recordingLabel", () => {
  it("keeps the author's own file name", () => {
    expect(recordingLabel("Sunday-Conference-Talk.mp3")).toBe("Sunday-Conference-Talk.mp3");
  });
  it("puts made-up names in plain words", () => {
    expect(recordingLabel("https://youtu.be/TNk0lvM7iew?is=PWsh")).toBe("your YouTube video");
    expect(recordingLabel("https://www.youtube.com/watch?v=TtHijgqceXo")).toBe("your YouTube video");
    expect(recordingLabel("brainstorm-2026-09-21T15:24:22")).toBe("your Sep 21 talk with T.H.E.O.");
    expect(recordingLabel("recording-2026-12-25T19-20-58.m4a")).toBe("your Dec 25 recording");
  });
  it("shortens a long name but keeps its ending", () => {
    const s = recordingLabel("The Year I Stopped Digging And Learned To Wait Part 2.mp3");
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s).toMatch(/…Part 2\.mp3$/);
  });
  it("never leaves the button without a name", () => {
    expect(recordingLabel(undefined)).toBe("your recording");
    expect(recordingLabel(" ")).toBe("your recording");
  });
});
