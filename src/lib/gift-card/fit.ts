// Text fitting for the gift card (BMO 2026-12-20). Pure functions, no I/O.
//
// The card art has fixed boxes for the giftee's name, the message and the from
// line (src/lib/gift-card/layout.json). Buyers can type a name up to 80
// characters and a message up to 300 (the database allows 500), so each box
// steps its font size down until the text fits. Widths come from the real
// fonts (glyph-widths.json); the renderer still clips each box, so a bad guess
// can only cut a line short, never spill over the art.

import widths from "./glyph-widths.json";

// Lives in gift-rules so the buy form can show it without loading the font tables.
import { DEFAULT_GIFT_MESSAGE } from "@/lib/gift-rules";
export { DEFAULT_GIFT_MESSAGE };
export const NAME_WHEN_BLANK = "You";
const MESSAGE_CAP = 500;
const NAME_CAP = 80;

type Face = "playfairItalic400" | "playfairItalic500" | "manrope500";

const TABLE: Record<Face, number[]> = {
  playfairItalic400: widths.playfairItalic400,
  playfairItalic500: widths.playfairItalic500,
  manrope500: widths.manrope500,
};

// Bidi overrides and other invisible controls would let a buyer flip or hide text on the card.
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

/** Width of one character in em. Accented letters use their base letter; emoji and CJK count as a full em. */
export function charEm(ch: string, face: Face): number {
  const table = TABLE[face];
  const code = ch.codePointAt(0) ?? 32;
  if (code >= 32 && code < 127) return table[code - 32];
  const base = ch.normalize("NFD").charAt(0);
  const baseCode = base.charCodeAt(0);
  if (baseCode >= 32 && baseCode < 127) return table[baseCode - 32];
  if (code === 0x2019 || code === 0x2018) return table["'".charCodeAt(0) - 32];
  if (code === 0x201c || code === 0x201d) return table['"'.charCodeAt(0) - 32];
  if (code >= 0x1100) return 1.0;
  return 0.62;
}

function textEm(text: string, face: Face): number {
  let total = 0;
  for (const ch of Array.from(text)) total += charEm(ch, face);
  return total;
}

/** Estimated line count for text wrapped at spaces in a box `width` px wide (long words break). */
export function countLines(text: string, fontSize: number, width: number, face: Face): number {
  let lines = 0;
  for (const para of text.split("\n")) {
    lines += 1;
    let used = 0;
    const space = charEm(" ", face) * fontSize;
    for (const word of para.split(" ")) {
      if (!word) continue;
      let w = textEm(word, face) * fontSize;
      const needed = used === 0 ? w : used + space + w;
      if (needed <= width) {
        used = needed;
        continue;
      }
      if (used > 0) {
        lines += 1;
        used = 0;
      }
      while (w > width) {
        lines += 1;
        w -= width;
      }
      used = w;
    }
  }
  return lines;
}

/** Collapse runs of spaces, strip invisible controls, cap the length. */
export function cleanName(name: string | null | undefined): string {
  const s = (name ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim();
  return Array.from(s).slice(0, NAME_CAP).join("");
}

/** Keep the buyer's line breaks but no more than one blank line in a row, no trailing spaces. */
export function cleanMessage(message: string | null | undefined): string {
  const s = (message ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return Array.from(s).slice(0, MESSAGE_CAP).join("");
}

export type NameFit = { text: string; fontSize: number; lineHeight: number };

/** Biggest size at which the name fits its box, down to a floor; the box clips anything past it. */
export function fitName(name: string | null | undefined, box: { width: number; height: number; maxFont: number }): NameFit {
  const text = cleanName(name) || NAME_WHEN_BLANK;
  const lineHeight = 1.08;
  const floor = Math.round(box.maxFont * 0.3);
  for (let size = box.maxFont; size >= floor; size = Math.floor(size * 0.93)) {
    // The renderer pads the name by 8% of the font size each side for italic swashes.
    const usable = (box.width - 0.16 * size) * 0.95;
    // One line may fill the box; wrapped names keep 10% clear so they don't crowd the subtitle.
    const allowed = Math.max(1, Math.floor((box.height * 0.9) / (size * lineHeight)));
    if (countLines(text, size, usable, "playfairItalic500") <= allowed) return { text, fontSize: size, lineHeight };
  }
  return { text, fontSize: floor, lineHeight };
}

export type MessageFit = {
  text: string;
  fontSize: number;
  lineHeight: number;
  from: string | null;
  fromSize: number;
  isDefault: boolean;
};

const MESSAGE_STEPS: Array<[number, number]> = [
  [24, 1.45],
  [22, 1.42],
  [20, 1.4],
  [18, 1.4],
  [17, 1.38],
  [16, 1.36],
  [15, 1.35],
  [14, 1.33],
  [13, 1.3],
];
const FROM_GAP = 8;

function fitFrom(from: string, width: number): { text: string; size: number } {
  const label = `From ${from}`;
  for (const size of [17, 15, 13]) {
    if (countLines(label, size, width, "manrope500") <= 1) return { text: label, size };
  }
  // Still too long at the smallest size: shorten to one line with an ellipsis.
  const chars = Array.from(label);
  while (chars.length > 6 && countLines(chars.join("") + "\u2026", 13, width, "manrope500") > 1) chars.pop();
  return { text: chars.join("").trimEnd() + "\u2026", size: 13 };
}

/** Size the quoted message (or the default line) and the from line to share the bookplate's message box. */
export function fitMessage(
  message: string | null | undefined,
  fromName: string | null | undefined,
  box: { width: number; height: number },
): MessageFit {
  const cleaned = cleanMessage(message);
  const isDefault = cleaned.length === 0;
  const body = isDefault ? DEFAULT_GIFT_MESSAGE : cleaned;
  const usable = box.width * 0.94;
  const fromClean = cleanName(fromName);
  const from = fromClean ? fitFrom(fromClean, usable) : null;
  const fromBlock = from ? from.size * 1.4 + FROM_GAP : 0;
  const room = box.height - fromBlock;

  const quoted = (t: string) => `\u201C${t}\u201D`;
  for (const [size, lh] of MESSAGE_STEPS) {
    const lines = countLines(quoted(body), size, usable, "playfairItalic400");
    if (lines * size * lh <= room) {
      return { text: quoted(body), fontSize: size, lineHeight: lh, from: from?.text ?? null, fromSize: from?.size ?? 17, isDefault };
    }
  }
  // Even the smallest size overflows (lots of line breaks): fold breaks into spaces, then trim to fit.
  const [size, lh] = MESSAGE_STEPS[MESSAGE_STEPS.length - 1];
  const maxLines = Math.max(1, Math.floor(room / (size * lh)));
  const folded = body.replace(/\n+/g, " ");
  let text = quoted(folded);
  if (countLines(text, size, usable, "playfairItalic400") > maxLines) {
    let chars = Array.from(folded);
    do {
      chars = chars.slice(0, Math.max(1, chars.length - 4));
      text = quoted(chars.join("").trimEnd() + "\u2026");
    } while (chars.length > 1 && countLines(text, size, usable, "playfairItalic400") > maxLines);
  }
  return { text, fontSize: size, lineHeight: lh, from: from?.text ?? null, fromSize: from?.size ?? 17, isDefault };
}

/** "Russel-gift-card.png": ASCII only, safe in a Content-Disposition header and a share sheet. */
export function giftCardFileName(toName: string | null | undefined): string {
  const ascii = cleanName(toName)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${ascii || "D.scribe"}-gift-card.png`;
}
