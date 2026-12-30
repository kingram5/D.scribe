/** Where the author's words came from, in words they would use. Pure. */
import { recordingLabel } from "@/lib/recording-label";

export interface EntrySource { kind: "recording" | "document"; file: string | null }

export const sourceName = (s: EntrySource): string => (s.kind === "document" && !s.file ? "your document" : recordingLabel(s.file));

/** "1 recording", "2 documents", or "3 sources" when they are mixed. */
export function countSources(list: EntrySource[]): string {
  const one = list.every((s) => s.kind === "recording") ? "recording" : list.every((s) => s.kind === "document") ? "document" : "source";
  return `${list.length} ${one}${list.length === 1 ? "" : "s"}`;
}
