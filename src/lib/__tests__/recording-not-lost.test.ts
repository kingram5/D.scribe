// A finished recording must survive leaving the Upload step (live-site bug,
// 2026-12-25: it said SAVED, the sticky next button erased it).
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { takeState } from "../recording-vault";

const read = (rel: string) => fs.readFileSync(path.join(__dirname, "..", "..", rel), "utf8");
const page = read("app/(main)/project/[projectId]/upload/page.tsx");
const engine = read("app/(main)/project/[projectId]/upload/useUploadEngine.ts");
const shell = read("components/ui/PageShell.tsx");

describe("a recording is never lost by leaving the Upload step", () => {
  it("every finished take is kept on the device and restored on return", () => {
    expect(engine).toMatch(/setRecordings\(\(prev\) => \[\.\.\.prev, file\]\);[\s\S]{0,220}keepTake\(projectId, file\)/);
    expect(engine).toMatch(/loadTakes\(projectId\)/);
  });
  it("the kept copy goes only once it was transcribed (here or on the server) or the writer removes it", () => {
    expect(engine).toMatch(/if \(txRes\.ok\) \{\s*setSent[\s\S]{0,80}dropTake/);
    expect(engine.match(/dropTake\(projectId/g)).toHaveLength(3);
  });
  it("a source that was already transcribed is not sent or billed again", () => {
    expect(engine).toMatch(/if \(sent\.includes\(file\)\) continue;/);
  });
  it("a take the server already transcribed, or is transcribing, is not offered again", () => {
    const now = Date.parse("2026-12-25T12:00:00Z");
    const row = (status: string, created_at = "2026-12-25T11:55:00Z", file_name = "a.m4a") => ({ status, created_at, file_name });
    expect(takeState("a.m4a", [row("failed"), row("transcribed")], now)).toBe("transcribed");
    expect(takeState("a.m4a", [row("transcribing")], now)).toBe("sending");
    expect(takeState("a.m4a", [row("transcribing", "2026-12-25T10:00:00Z")], now)).toBe("unsent");
    expect(takeState("a.m4a", [row("uploaded"), row("failed")], now)).toBe("unsent");
    expect(takeState("a.m4a", [row("transcribed", undefined, "b.m4a")], now)).toBe("unsent");
  });
  it("a new take after a finished batch is not treated as all done", () => {
    expect(engine).toMatch(/const allDone =\s*unsent\.length === 0 && !isRecording && !isPaused/);
  });
  it("the page warns before leaving and clears the warning when it goes", () => {
    expect(page).toMatch(/setUnsavedEdits\(leaveMessage\);\s*return \(\) => setUnsavedEdits\(null\);/);
  });
  it("the sticky next button sends waiting audio without a leave warning", () => {
    expect(page).toMatch(/sendsAudio \? handleInitialize/);
    expect(page).toMatch(/nextKeepsWork=\{sendsAudio\}/);
    expect(shell.match(/leaveWarning && !nextKeepsWork && onNextClick/g)).toHaveLength(2);
  });
});
