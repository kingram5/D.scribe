import JSZip from "jszip";
import { xml2js, type Element } from "xml-js";
import { DocumentError } from "./errors";
import { joinLines } from "./text";

/** What one part of a Word file may unpack to. A 300-page book is well under 10 MB. */
export const MAX_PART_BYTES = 30 * 1024 * 1024;

type Part = { internalStream(type: "uint8array"): JSZip.JSZipStreamHelper<Uint8Array> };
type Paragraph = { text: string; heading: boolean };

/** Unpack one part, counting as it goes: a zip can lie about its own size. */
function unpack(entry: JSZip.JSZipObject, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const stream = (entry as unknown as Part).internalStream("uint8array");
    stream
      .on("data", (chunk) => {
        size += chunk.length;
        if (size > limit) {
          stream.pause();
          chunks.length = 0;
          reject(new DocumentError("too_big"));
        } else {
          chunks.push(chunk);
        }
      })
      .on("error", () => reject(new DocumentError("damaged")))
      .on("end", () => {
        const all = new Uint8Array(size);
        let at = 0;
        for (const c of chunks) { all.set(c, at); at += c.length; }
        resolve(new TextDecoder(all[0] === 0xff && all[1] === 0xfe ? "utf-16le" : "utf-8").decode(all));
      })
      .resume();
  });
}

const local = (n: Element) => (n.name ?? "").split(":").pop();
const attr = (n: Element | undefined, name: string) =>
  String(Object.entries(n?.attributes ?? {}).find(([k]) => k.split(":").pop() === name)?.[1] ?? "");

// Settings, field codes, text removed with Track Changes, and pronunciation guides.
const SKIP = new Set(["pPr", "rPr", "sdtPr", "sdtEndPr", "tblPr", "trPr", "tcPr", "sectPr", "del", "moveFrom", "delText", "instrText", "delInstrText", "rt"]);

/** Word saves some boxes twice, for new and old versions. Read one. */
const pickAlternate = (n: Element) => (n.elements ?? []).filter((e) => local(e) === "Choice" || local(e) === "Fallback").slice(0, 1);

function readParagraph(p: Element, out: Paragraph[]) {
  const boxes: Element[] = [];
  const read = (n: Element): string => {
    if (n.type === "text" || n.type === "cdata") return "";
    const name = local(n) ?? "";
    if (SKIP.has(name)) return "";
    if (name === "t") return (n.elements ?? []).map((e) => String(e.text ?? e.cdata ?? "")).join("");
    if (name === "tab" || name === "ptab") return "\t";
    if (name === "br" || name === "cr") return "\n";
    if (name === "noBreakHyphen") return "-";
    if (name === "txbxContent") { boxes.push(n); return ""; }
    return (name === "AlternateContent" ? pickAlternate(n) : n.elements ?? []).map(read).join("");
  };
  const style = p.elements?.find((e) => local(e) === "pPr")?.elements?.find((e) => local(e) === "pStyle");
  out.push({ text: read(p), heading: /^(heading|title|subtitle)/i.test(attr(style, "val")) });
  for (const box of boxes) readBlocks(box, out);
}

function readBlocks(n: Element, out: Paragraph[]) {
  for (const child of (local(n) === "AlternateContent" ? pickAlternate(n) : n.elements ?? [])) {
    const name = local(child) ?? "";
    if (name === "p") readParagraph(child, out);
    else if (!SKIP.has(name)) readBlocks(child, out);
  }
}

// Whitespace-only text must be kept: Word often stores the space between two
// words in a run of its own.
const parse = (xml: string) => xml2js(xml, { compact: false, captureSpacesBetweenElements: true, ignoreComment: true, ignoreDoctype: true, ignoreInstruction: true }) as Element;

/** The author's words from a .docx, in reading order; footnotes and endnotes follow the text. */
export async function readDocx(bytes: Uint8Array): Promise<string> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new DocumentError("damaged");
  }
  const main = zip.file("word/document.xml") ?? zip.file(/^word\/document\d*\.xml$/)[0];
  if (!main) throw new DocumentError("damaged");
  try {
    const paragraphs: Paragraph[] = [];
    readBlocks(parse(await unpack(main, MAX_PART_BYTES)), paragraphs);
    for (const kind of ["footnote", "endnote"]) {
      const part = zip.file(`word/${kind}s.xml`);
      if (!part) continue;
      const root = parse(await unpack(part, MAX_PART_BYTES)).elements?.find((e) => local(e) === `${kind}s`);
      for (const note of root?.elements ?? []) {
        // Word's own separator lines carry a type; the author's notes don't.
        if (local(note) !== kind || (attr(note, "type") && attr(note, "type") !== "normal")) continue;
        paragraphs.push({ text: "", heading: false });
        readBlocks(note, paragraphs);
      }
    }
    return joinLines(paragraphs, 80);
  } catch (err) {
    throw err instanceof DocumentError ? err : new DocumentError("damaged");
  }
}
