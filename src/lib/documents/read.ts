import { DocumentError, type DocumentProblem } from "./errors";
import { byteLength, DOCUMENT_LIMITS, documentSegments, joinLines, tidyDocumentText } from "./text";

/** Opens the author's file in their own browser. Only the words leave it. */

type DocumentKind = "docx" | "pdf" | "text";
export type FileKind = { audio: true } | { document: DocumentKind } | { problem: DocumentProblem };

const BY_EXT: Record<string, DocumentKind> = { docx: "docx", pdf: "pdf", txt: "text", text: "text", md: "text", markdown: "text" };
const BY_MIME: Record<string, DocumentKind> = {
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/pdf": "pdf",
  "text/plain": "text",
  "text/markdown": "text",
};
const AUDIO_EXT = /^(mp3|wav|m4a|mp4|webm|ogg|oga|opus|aac|flac|mov)$/;
const PICTURE_EXT = /^(jpe?g|png|heic|heif|webp|gif|tiff?|bmp|svg)$/;
const OTHER_EXT = /^(rtf|odt|pages|epub|html?|xlsx?|pptx?|csv|zip|key|numbers|json|docm|dotx?|wps|gdoc)$/;

/** Phones often report no type at all, so the name decides first. */
export function fileKind(file: Pick<File, "name" | "type">, dropped = false): FileKind {
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase() ?? "";
  const type = file.type.split(";")[0].toLowerCase();
  if (AUDIO_EXT.test(ext)) return { audio: true };
  if (Object.hasOwn(BY_EXT, ext)) return { document: BY_EXT[ext] };
  if (ext === "doc" || type === "application/msword") return { problem: "old_word" };
  if (PICTURE_EXT.test(ext) || type.startsWith("image/")) return { problem: "picture" };
  if (type.startsWith("audio/") || type.startsWith("video/")) return { audio: true };
  if (Object.hasOwn(BY_MIME, type)) return { document: BY_MIME[type] };
  if (OTHER_EXT.test(ext) || (type && type !== "application/octet-stream")) return { problem: "unsupported" };
  // No clue at all. Picked: treated as a recording, as it always was. Dropped:
  // never was one (it could be a folder), so say so.
  return dropped ? { problem: "unsupported" } : { audio: true };
}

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
  /** PDF pages that are pictures, so their words were left out. */
  skippedPages: number[];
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
  if (kind === "docx") {
    // Word wraps a locked .docx in the old .doc container; so is a renamed .doc.
    if (starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) throw new DocumentError(hasBytes(bytes, "EncryptedPackage") ? "password" : "old_word");
    raw = await (await import("./docx")).readDocx(bytes);
  } else if (kind === "pdf") {
    ({ text: raw, skippedPages } = await (await import("./pdf")).readPdf(bytes));
  } else {
    raw = readPlainText(bytes);
  }

  const text = tidyDocumentText(raw);
  if (documentSegments(text).length === 0) throw new DocumentError("empty");
  if (byteLength(text) > DOCUMENT_LIMITS.maxTextBytes) throw new DocumentError("too_long");
  return { text, skippedPages };
}
