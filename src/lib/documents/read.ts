import { DocumentError, type DocumentProblem } from "./errors";
import { type DocumentPart, SCAN_LIMITS } from "./scan";
import { byteLength, DOCUMENT_LIMITS, documentSegments, joinLines, tidyDocumentText } from "./text";

/** Opens the author's file in their own browser. Only the words leave it. */

type DocumentKind = "docx" | "pdf" | "text";
export type FileKind = { audio: true } | { document: DocumentKind } | { photo: true } | { problem: DocumentProblem };

const BY_EXT: Record<string, DocumentKind> = { docx: "docx", pdf: "pdf", txt: "text", text: "text", md: "text", markdown: "text" };
const BY_MIME: Record<string, DocumentKind> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/pdf": "pdf",
  "text/plain": "text",
  "text/markdown": "text",
};
const AUDIO_EXT = /^(mp3|wav|m4a|mp4|webm|ogg|oga|opus|aac|flac|mov)$/;
const PHOTO_EXT = /^(jpe?g|png|webp|heic|heif)$/;
const PHOTO_MIME = /^image\/(jpe?g|png|webp|hei[cf])$/;
const PICTURE_EXT = /^(jpe?g|png|heic|heif|webp|gif|tiff?|bmp|svg)$/;
const OTHER_EXT = /^(rtf|odt|pages|epub|html?|xlsx?|pptx?|csv|zip|key|numbers|json|docm|dotx?|wps|gdoc)$/;

/** Phones often report no type at all, so the name decides first. */
export function fileKind(file: Pick<File, "name" | "type">, dropped = false): FileKind {
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() ?? "";
  const type = file.type.split(";")[0].toLowerCase();
  if (AUDIO_EXT.test(ext)) return { audio: true };
  if (Object.hasOwn(BY_EXT, ext)) return { document: BY_EXT[ext] };
  if (ext === "doc" || type === "application/msword") return { problem: "old_word" };
  if (PHOTO_EXT.test(ext) || (!PICTURE_EXT.test(ext) && PHOTO_MIME.test(type))) return { photo: true };
  if (PICTURE_EXT.test(ext) || type.startsWith("image/")) return { problem: "picture" };
  if (type.startsWith("audio/") || type.startsWith("video/")) return { audio: true };
  if (Object.hasOwn(BY_MIME, type)) return { document: BY_MIME[type] };
  if (OTHER_EXT.test(ext) || (type && type !== "application/octet-stream")) return { problem: "unsupported" };
  // No clue at all. Picked: treated as a recording, as it always was. Dropped:
  // never was one (it could be a folder), so say so.
  return dropped ? { problem: "unsupported" } : { audio: true };
}

/** Written pages photographed one by one are shown as Page 1, 2, 3. */
export const isPhotoName = (name: string) => PHOTO_EXT.test(/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "");

const starts = (b: Uint8Array, ...sig: number[]) => sig.every((v, i) => b[i] === v);

function hasBytes(b: Uint8Array, text: string): boolean {
  const sig = [...text].flatMap((c) => [c.charCodeAt(0), 0]);
  outer: for (let i = 0; i + sig.length <= b.length; i++) {
    for (let j = 0; j < sig.length; j++) if (b[i + j] !== sig[j]) continue outer;
    return true;
  }
  return false;
}

export function readPlainText(b: Uint8Array): string {
  let text: string;
  if (starts(b, 0xff, 0xfe)) text = new TextDecoder("utf-16le").decode(b);
  else if (starts(b, 0xfe, 0xff)) text = new TextDecoder("utf-16be").decode(b);
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(b);
    } catch {
      text = new TextDecoder("windows-1252").decode(b); // older Windows Notepad files
    }
  }
  // A text file never holds NUL characters; a renamed program or photo does.
  if (text.includes("\u0000")) throw new DocumentError("damaged");
  // 120: lines the author (or their email program) wrapped by hand stay together.
  return joinLines(tidyDocumentText(text).split("\n").map((t) => ({ text: t })), 120);
}

export interface ReadDocument {
  text: string;
  /** Picture pages past the number we read from one file, so their words were left out. */
  skippedPages: number[];
  /** Set when some pages are pictures: they are read one at a time, for Ink, when the writer presses Transcribe. */
  scan?: ScannedPages;
  /** Pages that are mostly a picture but carry text too. Their text is used, free, unless the writer asks for the pictures to be read. */
  textPictures?: TextPictures;
}

export interface TextPictures {
  pages: number[];
  /** What to read, and what stays typed, if the writer asks. Missing when that is more pages than we read from one file. */
  scan?: ScannedPages;
  /** Pages from this one on weren't looked at. */
  uncheckedFrom?: number;
}

export interface ScannedPages {
  /** sha-256 of the file: the same file is always the same document, so its pages are only ever paid for once. */
  id: string;
  pages: number[];
  /** Typed pages in between. Free, and saved first. */
  parts: DocumentPart[];
}

export async function fileHash(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Typed pages after the last picture page we read are one run again. */
function joinPast(parts: DocumentPart[], from: number | undefined): DocumentPart[] {
  if (!from) return parts;
  const after = parts.filter((p) => p.page > from);
  return [...parts.filter((p) => p.page < from), ...(after.length ? [{ page: after[0].page, text: after.map((p) => p.text).join("\n\n") }] : [])];
}

export async function readDocument(file: File, kind: DocumentKind): Promise<ReadDocument> {
  if (file.size === 0) throw new DocumentError("empty");
  if (file.size > DOCUMENT_LIMITS.maxFileBytes) throw new DocumentError("too_big");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new DocumentError("damaged");
  }

  let raw = "";
  let skippedPages: number[] = [];
  let scan: ScannedPages | undefined;
  let textPictures: TextPictures | undefined;
  if (kind === "docx") {
    // Word wraps a locked .docx in the old .doc container; so is a renamed .doc.
    if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) throw new DocumentError(hasBytes(bytes, "EncryptedPackage") ? "password" : "old_word");
    raw = await (await import("./docx")).readDocx(bytes);
  } else if (kind === "pdf") {
    const pdf = await (await import("./pdf")).readPdf(bytes);
    raw = pdf.text;
    const pages = pdf.picturePages.slice(0, SCAN_LIMITS.maxPages);
    skippedPages = pdf.picturePages.slice(SCAN_LIMITS.maxPages);
    // The reader above took the bytes with it, so the hash reads the file again.
    const id = pages.length || pdf.textPictures.length ? await fileHash(file) : "";
    if (pages.length) scan = { id, pages, parts: joinPast(pdf.partsAround(pdf.picturePages), skippedPages[0]) };
    if (pdf.textPictures.length || pdf.uncheckedFrom) {
      const all = [...pdf.picturePages, ...pdf.textPictures].sort((a, b) => a - b);
      const fits = pdf.textPictures.length > 0 && all.length <= SCAN_LIMITS.maxPages;
      textPictures = { pages: pdf.textPictures, uncheckedFrom: pdf.uncheckedFrom, scan: fits ? { id, pages: all, parts: pdf.partsAround(all) } : undefined };
    }
  } else {
    raw = readPlainText(bytes);
  }

  const text = tidyDocumentText(raw);
  if (!scan && documentSegments(text).length === 0) throw new DocumentError("empty");
  if (byteLength(text) > DOCUMENT_LIMITS.maxTextBytes) throw new DocumentError("too_long");
  return { text, skippedPages, scan, textPictures };
}
