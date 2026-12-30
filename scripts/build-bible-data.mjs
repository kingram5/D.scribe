// Turns a bible.helloao.org complete.json into one small file per book:
//   src/data/bible/<bsb|kjv>/<BOOK>.json = [chapter][verse] -> text (null = verse not in this translation)
// Usage: node scripts/build-bible-data.mjs <complete.json> <bsb|kjv>
// Only run it on public-domain texts. The download's own licence block is checked.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [input, id] = process.argv.slice(2);
const data = JSON.parse(readFileSync(input, "utf8"));
if (!data.translation.license?.publicDomain) throw new Error(`${data.translation.name} is not marked public domain`);

const out = `src/data/bible/${id}`;
mkdirSync(out, { recursive: true });
let verses = 0;
for (const book of data.books) {
  const chapters = book.chapters.map(({ chapter }) => {
    const rows = [];
    for (const item of chapter.content) {
      if (item.type !== "verse") continue;
      // Footnote marks, headings and psalm titles are not part of the verse.
      const text = item.content
        .map((p) => (typeof p === "string" ? p : p.text && !p.descriptive ? p.text : " "))
        .join(" ")
        .replace(/¶/g, " ")
        .replace(/\s+/g, " ")
        .replace(/ ([,.;:!?’”)])/g, "$1")
        .replace(/([“‘(]) /g, "$1")
        // Verses set as poetry arrive in lines; the dash belongs tight, as printed.
        .replace(/ ?— ?/g, "—")
        .trim();
      rows[item.number - 1] = text || null;
      if (text) verses++;
    }
    return Array.from(rows, (v) => v ?? null);
  });
  writeFileSync(`${out}/${book.id}.json`, JSON.stringify(chapters));
}
console.log(id, data.books.length, "books", verses, "verses");
