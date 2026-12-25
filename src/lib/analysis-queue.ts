import { chunkTranscript } from "@/lib/chunker";

/**
 * Which recordings Analysis still has to read, in what order, and from where.
 *
 * Analysis used to read only the newest recording, so a book made from several
 * recordings got an outline built from a fraction of the author's words. Now
 * every recording is read once, oldest first. A recording that already has key
 * points is never read again: the key-points route inserts on every call, so a
 * second read would duplicate the points and charge for them twice.
 *
 * Progress lives in the browser so a run that stops halfway (out of Ink, tab
 * closed) picks up at the next part instead of skipping the rest.
 */

export interface QueueTranscript {
  id: string;
  full_text?: string | null;
  word_count?: number | null;
}

export interface QueueKeyPoint {
  transcript_id: string | null;
  created_at?: string;
}

/** Next part to read per recording, or "done". */
export type ReadProgress = Record<string, number | "done">;

export interface QueueItem {
  id: string;
  /** First part still to read. */
  from: number;
  /** Parts in the whole recording. */
  total: number;
}

export function unreadRecordings(
  transcripts: QueueTranscript[],
  keyPoints: QueueKeyPoint[],
  progress: ReadProgress = {}
): QueueItem[] {
  // The route saves each part's points in one insert, so one timestamp = one part.
  const partsSaved = new Map<string, Set<string>>();
  for (const kp of keyPoints) {
    if (!kp.transcript_id) continue;
    const parts = partsSaved.get(kp.transcript_id) ?? new Set<string>();
    parts.add(kp.created_at ?? "");
    partsSaved.set(kp.transcript_id, parts);
  }

  const queue: QueueItem[] = [];
  for (const t of transcripts) {
    if (!t.full_text || !((t.word_count ?? 0) > 0)) continue;
    const total = chunkTranscript(t.full_text).length;
    if (total === 0) continue;
    const saved = partsSaved.get(t.id)?.size ?? 0;
    const at = progress[t.id];

    // "done" with nothing found is trusted, unless the book has no points at
    // all: then there is nothing to outline and another try is the only way on.
    if (at === "done" && keyPoints.length > 0) continue;
    if (typeof at === "number") {
      // A part can be saved without the browser hearing back; never re-read it.
      const from = Math.max(at, saved);
      if (from < total) queue.push({ id: t.id, from, total });
      continue;
    }
    if (saved > 0) continue;
    queue.push({ id: t.id, from: 0, total });
  }
  return queue;
}

const progressKey = (projectId: string) => `ds-analysis-read:${projectId}`;
const voiceKey = (projectId: string) => `ds-analysis-voice-owed:${projectId}`;

export function loadProgress(projectId: string): ReadProgress {
  try {
    const parsed = JSON.parse(localStorage.getItem(progressKey(projectId)) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveProgress(projectId: string, transcriptId: string, at: number | "done"): void {
  try {
    localStorage.setItem(progressKey(projectId), JSON.stringify({ ...loadProgress(projectId), [transcriptId]: at }));
  } catch {
    // Storage blocked: the run still works, it just can't resume mid-recording.
  }
}

/** Set while recordings have been read but the voice profile hasn't heard them. */
export function voiceOwed(projectId: string): boolean {
  try { return localStorage.getItem(voiceKey(projectId)) === "1"; } catch { return false; }
}

export function setVoiceOwed(projectId: string, owed: boolean): void {
  try {
    if (owed) localStorage.setItem(voiceKey(projectId), "1");
    else localStorage.removeItem(voiceKey(projectId));
  } catch { /* see saveProgress */ }
}

/**
 * POST that waits out the per-minute limit. A book with many short recordings
 * makes more calls in a minute than the limit allows; the server refuses those
 * before any Ink is spent, so the same call is simply sent again.
 */
export async function postPatiently(
  url: string,
  body: unknown,
  onWait?: () => void,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status !== 429 || attempt >= 3) return res;
    const seconds = Number(res.headers.get("Retry-After"));
    onWait?.();
    await sleep((Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 60) : 20) * 1000 + 500);
  }
}
