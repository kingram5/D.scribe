import { TOO_LONG } from "./text";

const SAY = {
  old_word: (n: string) => `${n} is an older Word file (.doc). Open it in Word, save it as .docx, and add it again.`,
  password: (n: string) => `${n} is locked with a password. Save a copy without the password and add that one.`,
  empty: (n: string) => `${n} has no words in it.`,
  damaged: (n: string) => `We couldn't open ${n}. It may be damaged. Save a fresh copy and try that one.`,
  too_big: (n: string) => `${n} is too big. Word, PDF and text files can be up to 50 MB.`,
  too_long: (n: string) => `${n} ${TOO_LONG}`,
  scanned: (n: string) => `${n} is a scan: pictures of pages, with no text we can read yet. If you have the typed version, add that one.`,
  unreadable: (n: string) => `We can open ${n}, but its letters are stored in a way we can't read. Try the Word version, or save it as a new PDF.`,
  picture: (n: string) => `${n} is a picture, and we can't read words from pictures yet. Type them into a Word or text file, or read them aloud with Record.`,
  unsupported: (n: string) => `We can't read ${n}. Add a Word (.docx), PDF or text file, or a recording.`,
} as const;

export type DocumentProblem = keyof typeof SAY;

export class DocumentError extends Error {
  constructor(public readonly problem: DocumentProblem) {
    super(problem);
    this.name = "DocumentError";
  }
}

const short = (n: string) => `“${n.length > 48 ? `${n.slice(0, 32).trimEnd()}…${n.slice(-12).trimStart()}` : n}”`;

/** A PDF that is part typed, part pictures: say which pages were left out. */
export function skippedMessage(pages: number[], fileName: string): string {
  if (pages.length === 1) return `Page ${pages[0]} of ${short(fileName)} is a picture, so any words on it were left out.`;
  return `${pages.length} pages of ${short(fileName)} are pictures (${pages.slice(0, 5).join(", ")}${pages.length > 5 ? "…" : ""}), so any words on them were left out.`;
}

/** Plain text for the card. React escapes it, so a file name can never become markup. */
export function problemMessage(problem: DocumentProblem, fileName: string): string {
  return SAY[problem](short(fileName));
}
