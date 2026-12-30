/**
 * The case Kyle asked about: a recording and a Word document, 120 made-up prayers
 * between them, six of them in both. Used by the unit tests and by the practice
 * walk, which loads this file straight into node (so: no path aliases, no enums).
 */
import fs from "fs";
import { Document, HeadingLevel, Packer, Paragraph } from "docx";

const data = JSON.parse(fs.readFileSync(new URL("../__fixtures__/prayers-120.json", import.meta.url), "utf8")) as { prayers: [string, string, string][]; spoken: Record<string, string> };

export interface Prayer { n: number; theme: string; subject: string; words: string }
export const prayers: Prayer[] = data.prayers.map(([theme, subject, words], i) => ({ n: i + 1, theme, subject, words }));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** 66 said, 54 typed. Numbers 61 to 66 are in both, and don't read exactly alike. */
export const said: Prayer[] = prayers.slice(0, 66).map((p) => ({ ...p, words: data.spoken[p.n] ?? p.words }));
export type Shape = "styled" | "line" | "short" | "numbered" | "none";
const SHAPES: Shape[] = ["styled", "line", "short", "numbered", "none"];
export const typed: (Prayer & { shape: Shape; heading: string | null })[] = prayers.slice(60).map((p, i) => {
  const shape = SHAPES[i % SHAPES.length];
  return { ...p, shape, heading: shape === "none" ? null : cap(p.subject) };
});
export const IN_BOTH = [61, 62, 63, 64, 65, 66];

/** What was said out loud, with the talk around it, in pieces wherever the speaker breathed. */
export function recording(): { start: number; end: number; text: string }[] {
  const out = ["Okay, is this thing on?", "I think we're recording."];
  said.forEach((p, i) => {
    if (i === 20) out.push("Sorry, that's the dog.");
    if (i === 41) out.push("Hold on, let me turn the page.");
    // Now and then no announcement at all, just the next prayer.
    if (i % 7 !== 6) out.push(`${i ? "The next one is" : "The first one is"} for ${p.subject}.`);
    out.push(p.words);
  });
  out.push("That's all I have for today.");
  const words = out.join(" ").split(" ");
  const segments: { start: number; end: number; text: string }[] = [];
  for (let i = 0, k = 0; i < words.length; k++) {
    const piece = words.slice(i, i + [9, 14, 6, 11][k % 4]);
    segments.push({ start: i * 0.4, end: (i + piece.length) * 0.4, text: piece.join(" ") });
    i += piece.length;
  }
  return segments;
}

/** A real .docx, typed the untidy way people type: some titles are Word headings, some are only a
 *  line above, some prayers are in short lines right under their title, some have no title. */
export async function wordFile(): Promise<Uint8Array<ArrayBuffer>> {
  const out: Paragraph[] = [new Paragraph({ text: "Prayers for Ordinary Days", heading: HeadingLevel.TITLE })];
  const line = (text: string) => out.push(new Paragraph(text));
  typed.forEach((p, i) => {
    if (i === 0 || i === 27) out.push(new Paragraph({ text: i ? "Part Two: Seasons and Home" : "Part One: Neighbors and Health", heading: HeadingLevel.HEADING_1 }));
    if (p.shape === "styled") {
      out.push(new Paragraph({ text: p.heading!, heading: HeadingLevel.HEADING_2 }));
      line(p.words);
      return;
    }
    line("");
    if (p.heading) line(p.shape === "numbered" ? `${i + 1}. ${p.heading}` : p.heading);
    if (p.shape === "short") p.words.split(/(?<=[.!?]) /).forEach(line);
    else line(p.words);
  });
  line("");
  line("To do: ask Ruth about the cover");
  return new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children: out }] })));
}

export const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** Answers a cut prompt from what is in it, the way a careful model would: numbers only. */
export function carefulCut(prompt: string): string {
  const document = prompt.includes("<document>");
  const out: { title: string; heading?: number[]; parts: number[][] }[] = [];
  let from = 0;
  let before: [number, string][] = [];
  for (const m of prompt.matchAll(/^\[(\d+)\] (.*)$/gm)) {
    const [n, text] = [Number(m[1]), m[2]];
    if (!from && /^(Lord|Father|God|Jesus|Thank you|Bless the cook)\b/.test(text)) {
      from = n;
      const talk = before.map(([, t]) => t).join(" ");
      const title = /(?:next|first) one is for (.+?)\.$/.exec(talk)?.[1] ?? "";
      const head = before.filter(([, t]) => !/^(Prayers for|Part (One|Two))/.test(t)).map(([k]) => k);
      out.push({ title: title && `For ${title}`, ...(document && head.length ? { heading: [head[0], head[head.length - 1]] } : {}), parts: [] });
    }
    if (!from) before.push([n, text]);
    else if (/\bAmen\.$/.test(text)) {
      out[out.length - 1].parts.push([from, n]);
      from = 0;
      before = [];
    }
  }
  return JSON.stringify({ prayers: out.filter((p) => p.parts.length) });
}
