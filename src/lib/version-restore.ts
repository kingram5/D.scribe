import type { ChapterContent } from "@/types";

/** The slice of useChapterEdits a restore needs. */
export interface RestoreEdits {
  holdSaves(): boolean;
  releaseSaves(): void;
  replaceFromServer(chapterId: string, persisted: string): void;
}

export type RestoreResult = { ok: true; latest: ChapterContent } | { ok: false; error: string };

async function errorMessage(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" && body.error ? body.error : fallback;
}

/**
 * Restore one version, then put the server's newest text in the editor.
 *
 * Order matters for stale-editor safety:
 * 1. Hold saves (refuse if one is already in flight), so nothing written from
 *    the pre-restore editor can land on top of the restore.
 * 2. POST the restore. On refusal the editor is untouched.
 * 3. Re-read the newest version from the server and replace the editor text,
 *    dropping that chapter's unsaved draft so it can't be saved back later.
 * 4. Release saves.
 */
export async function restoreChapterVersion(opts: {
  chapterId: string;
  version: number;
  edits: RestoreEdits;
  onLatest: (chapterId: string, latest: ChapterContent) => void;
  fetcher?: typeof fetch;
}): Promise<RestoreResult> {
  const { chapterId, version, edits, onLatest } = opts;
  const fetcher = opts.fetcher ?? fetch;
  if (!edits.holdSaves()) {
    return { ok: false, error: "Your edits are still saving. Try again in a moment." };
  }
  try {
    const res = await fetcher(`/api/chapter-content/${chapterId}/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version }),
    });
    if (!res.ok) return { ok: false, error: await errorMessage(res, "The restore didn't go through. Nothing changed.") };
    const restored = (await res.json().catch(() => null)) as ChapterContent | null;
    if (!restored || typeof restored.content !== "string" || typeof restored.version !== "number") {
      return { ok: false, error: "The restore wasn't confirmed. Reload the page to see your newest version." };
    }

    // Newest from the server, not the restore reply: another save may already
    // sit on top. Fall back to the restored row if the re-read fails or lags.
    let latest: ChapterContent = restored;
    try {
      const fresh = await fetcher(`/api/chapter-content/${chapterId}`);
      const data = fresh.ok ? ((await fresh.json()) as ChapterContent) : null;
      if (data && typeof data.content === "string" && typeof data.version === "number" && data.version >= restored.version) {
        latest = data;
      }
    } catch { /* keep the restored row */ }

    edits.replaceFromServer(chapterId, latest.content);
    onLatest(chapterId, latest);
    return { ok: true, latest };
  } catch {
    // The request may or may not have reached the server: don't claim either.
    return { ok: false, error: "The restore couldn't be confirmed. Reload this page to see your newest version before you keep editing." };
  } finally {
    edits.releaseSaves();
  }
}
