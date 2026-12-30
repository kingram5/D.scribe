import { DOCUMENT_SPEAKER } from "@/lib/speakers";
import type { TranscriptSegment } from "@/types";

/**
 * Text the author already wrote (Word, PDF, text files) becomes a transcript,
 * word for word. Pure code, shared by the browser (which opens the file) and
 * the server (which checks and stores the text). No model reads it.
 */

export const DOCUMENT_LIMITS = {
  /** The file itself, opened in the author's browser. */
  maxFileBytes: 50 * 1024 * 1024,
  /**
   * The text, in UTF-8 bytes. The transcript page sends and receives it twice
   * (full_text and segments) and Vercel stops a body at about 4.5 MB.
   */
  maxTextBytes: 1_000_000,
  /** Every transcript in one book, as stored: the project's pages load them in one reply. */
  maxProjectBytes: 4_000_000,
} as const;

export const TOO_LONG = "is too long to add in one go. Split it into files of about 150,000 words or less.";

export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** Same words, tidy edges: plain line endings, no control characters, no trailing spaces. */
export function tidyDocumentText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?|[\v\u0085\u2028]/g, "\n")
    .replace(/[\f\u2029]/g, "\n\n")
    .replace(/[\u0000-\u0008\u000E-\u001F\u007F]/g, "")
    // Half of a broken emoji: the database refuses it.
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (m) => (m.length === 2 ? m : "\uFFFD"))
    .replace(/[^\S\n]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+|\s+$/g, "");
}

/**
 * Put lines (or Word paragraphs) back together. A blank one ends a paragraph.
 * Two short ones in a row stay together on their own lines, which is how poems,
 * prayers and lists are typed; a long one is a paragraph by itself.
 */
export function joinLines(lines: { text: string; heading?: boolean }[], shortLine: number): string {
  let out = "";
  let prev: { text: string; heading?: boolean } | null = null;
  for (const line of lines) {
    if (line.text.trim()) {
      const together = prev && !prev.heading && !line.heading && prev.text.length <= shortLine && line.text.length <= shortLine;
      if (out) out += together ? "\n" : "\n\n";
      out += line.text;
      prev = line;
    } else {
      prev = null;
    }
  }
  return out;
}

/**
 * One segment per paragraph. A document has no clock, so every segment is zero
 * long at zero: the delivery readers (pace, pauses) then find nothing to say
 * about it instead of reading paragraph lengths as slow or fast speech.
 */
export function documentSegments(text: string): TranscriptSegment[] {
  return text
    .split(/\n(?:[^\S\n]*\n)+/)
    .map((p) => p.trimEnd())
    .filter((p) => p.trim())
    .map((p) => ({ start: 0, end: 0, text: p, speaker: DOCUMENT_SPEAKER }));
}

export const joinSegments = (segments: Pick<TranscriptSegment, "text">[]) => segments.map((s) => s.text).join("\n\n");

export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;
