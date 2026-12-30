import type { SupabaseClient } from "@supabase/supabase-js";
import type { SpeakerMap } from "@/lib/speakers";
import type { TranscriptSegment } from "@/types";
import { heldRev, insertPage, markPage, type Scan, scanOf, withScan } from "./scan";
import { countWords, joinSegments } from "./text";

const ALREADY_THERE = "23505";
const TRIES = 8;

export interface StoredScan {
  segments: TranscriptSegment[];
  speaker_map: SpeakerMap | null;
}

export async function loadScan(db: SupabaseClient, projectId: string, id: string): Promise<StoredScan | null> {
  const { data, error } = await db.from("transcripts").select("segments, speaker_map").eq("id", id).eq("project_id", projectId).maybeSingle();
  if (error) throw new Error(`document page: load failed: ${error.message}`);
  return data ? { segments: data.segments ?? [], speaker_map: data.speaker_map } : null;
}

export const pageState = (row: StoredScan | null, page: number): "read" | "blank" | null => {
  const scan = scanOf(row?.speaker_map);
  return scan?.read.includes(page) ? "read" : scan?.blank.includes(page) ? "blank" : null;
};

/**
 * Save one page's words and its place in the paid list, together. Returns
 * "saved" to exactly one caller per page: that caller, and only that one, may
 * charge for it.
 *
 * The first page of a file inserts the row, and the database lets one insert
 * through. Every later page is an update that names the version it read
 * (scan.rev) and changes it, so of two at once the second matches no row, reads
 * again, and either finds its page already there or adds it beside the other.
 * An empty `added` records a page with nothing on it.
 */
export async function savePage(
  db: SupabaseClient,
  at: { projectId: string; id: string; fileName: string; pages: number[]; page: number; alsoBlank?: number[]; since: string },
  added: TranscriptSegment[],
): Promise<"saved" | "already"> {
  const as = added.length ? "read" : "blank";
  for (let i = 0; i < TRIES; i++) {
    const row = await loadScan(db, at.projectId, at.id);
    if (pageState(row, at.page)) return "already";
    const scan: Scan = scanOf(row?.speaker_map) ?? { rev: "", pages: at.pages, read: [], blank: [] };
    const next = markPage(scan, at.page, as, crypto.randomUUID(), at.alsoBlank);
    const segments = insertPage(row?.segments ?? [], at.page, added);
    const fullText = joinSegments(segments);
    const words = { full_text: fullText, segments, word_count: countWords(fullText), speaker_map: withScan(row?.speaker_map, next) };

    if (row) {
      // A row with no page list was not made by a scan; adding to it can't be made safe.
      if (!scan.rev) throw new Error("document page: this document has no page list");
      const { data, error } = await db.from("transcripts").update(words)
        .eq("id", at.id).eq("project_id", at.projectId).contains("speaker_map", heldRev(scan.rev)).select("id");
      if (error) throw new Error(`document page: save failed: ${error.message}`);
      if (data?.length) return "saved";
      continue;
    }

    // A blank page alone makes no transcript. It costs nothing, so it needs no record.
    if (!added.length) return "saved";
    const { error: uploadError } = await db.from("audio_uploads").insert({
      id: at.id, project_id: at.projectId, file_path: "", file_name: at.fileName, file_size_bytes: 0, status: "transcribed",
    });
    if (uploadError && uploadError.code !== ALREADY_THERE) throw new Error(`document page: save failed: ${uploadError.message}`);
    const { error } = await db.from("transcripts").insert({
      id: at.id, audio_upload_id: at.id, project_id: at.projectId, ...words, speaker_count: 1, created_at: at.since, speakers_confirmed_at: new Date().toISOString(),
    });
    if (!error) return "saved";
    // Never remove the upload row here: another request may just have hung a paid page on it.
    if (error.code !== ALREADY_THERE) throw new Error(`document page: save failed: ${error.message}`);
  }
  throw new Error("document page: too many saves at once");
}
