import { SCAN_LIMITS } from "./scan";
import { TOO_LONG } from "./text";

const SAY = {
  old_word: (n: string) => `${n} is an older Word file (.doc). Open it in Word, save it as .docx, and add it again.`,
  password: (n: string) => `${n} is locked with a password. Save a copy without the password and add that one.`,
  empty: (n: string) => `${n} has no words in it.`,
  damaged: (n: string) => `We couldn't open ${n}. It may be damaged. Save a fresh copy and try that one.`,
  too_big: (n: string) => `${n} is too big. Word, PDF and text files can be up to 50 MB.`,
  too_long: (n: string) => `${n} ${TOO_LONG}`,
  scan_too_long: (n: string) => `${n} is a scan of more than ${SCAN_LIMITS.maxPages} pages. We read up to ${SCAN_LIMITS.maxPages} scanned pages from one file, so split it into smaller PDFs and add those.`,
  unreadable: (n: string) => `We can open ${n}, but its letters are stored in a way we can't read. Try the Word version, or save it as a new PDF.`,
  picture: (n: string) => `${n} is a kind of picture we can't read. Save it as a JPEG or PNG and add that one.`,
  heic: (n: string) => `This browser can't open ${n}. It's an iPhone photo (HEIC). Add it from your iPhone, or save it as a JPEG first.`,
  bad_picture: (n: string) => `We couldn't open ${n}. The photo may be damaged. Take it again, or save it as a JPEG and add that one.`,
  photo_too_big: (n: string) => `${n} is too big. Photos can be up to 50 MB.`,
  not_checked: (n: string) => `We couldn't add ${n} just now. Check your connection and add it again.`,
  unsupported: (n: string) => `We can't read ${n}. Add a Word (.docx), PDF or text file, or a recording.`,
} as const;

export type DocumentProblem = keyof typeof SAY;

export class DocumentError extends Error {
  constructor(public readonly problem: DocumentProblem) {
    super(problem);
    this.name = "DocumentError";
  }
}

export const short = (n: string) => `“${n.length > 48 ? `${n.slice(0, 32).trimEnd()}…${n.slice(-12).trimStart()}` : n}”`;

/** A PDF with more picture pages than we read from one file: say which pages were left out. */
export function skippedMessage(pages: number[], fileName: string): string {
  if (pages.length === 1) return `Page ${pages[0]} of ${short(fileName)} is a picture past the ${SCAN_LIMITS.maxPages} we read from one file, so any words on it were left out.`;
  return `${pages.length} pages of ${short(fileName)} (${pages.slice(0, 5).join(", ")}${pages.length > 5 ? "…" : ""}) are pictures past the ${SCAN_LIMITS.maxPages} we read from one file, so any words on them were left out.`;
}

/** Plain text for the card. React escapes it, so a file name can never become markup. */
export function problemMessage(problem: DocumentProblem, fileName: string): string {
  return SAY[problem](short(fileName));
}
