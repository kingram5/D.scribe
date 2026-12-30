/** The First draft step of a book of prayers: what the page sees, and saving texts. Server only. */
import { NextResponse } from "next/server";
import { countWords, draftEntry, edgesOf, expectedWords, isMode, nextUp, readFeel, readStamp, samplesOf, takeBatch, toWrite, type DraftEntry, type EntryFeel, type EntryMode, type EntryStamp, type EntryVersion } from "@/lib/entries/draft";
import { expectedInk } from "@/lib/entries/price";
import { loadBook, targetWords, type Book } from "@/lib/entries/server";
import { inkMeterV2 } from "@/lib/ink";
import { logger } from "@/lib/logger";

export interface Draft { mode: EntryMode; feel: EntryFeel; entries: DraftEntry[] }

/** What the page shows. The texts are the ones in the book now. */
export interface DraftView {
  title: string;
  mode: EntryMode;
  freedom: number;
  feel: EntryFeel;
  /** `edges`: the first and last sentence of one kept as is, which can be taken off. */
  entries: (Omit<DraftEntry, "ready" | "version"> & { edges: { first: string; last: string } | null })[];
  /** The first ones written, waiting for "Looks good". */
  samples: string[];
  /** How many a model still has to write, how many the next press writes, and about what that costs. */
  left: number;
  next: number;
  ink: { low: number; high: number };
  /** Texts that only need putting in place: their own words, or a rewrite they already have. Free. */
  settle: number;
}

/** A page of rows is at most 1,000, and every version counts, so ask for a few prayers at a time. */
const PER_QUERY = 10;

export async function loadDraft(b: Book): Promise<Draft | NextResponse> {
  const ids = b.entries.map((e) => e.id);
  const versions = new Map<string, EntryVersion[]>();
  for (let i = 0; i < ids.length; i += PER_QUERY * 8) {
    const chunks = Array.from({ length: 8 }, (_, k) => ids.slice(i + k * PER_QUERY, i + (k + 1) * PER_QUERY)).filter((c) => c.length);
    const got = await Promise.all(chunks.map((c) => b.db.from("chapter_contents").select("chapter_id, version, content, generation_params").in("chapter_id", c).order("version", { ascending: false })));
    for (const { data, error } of got) {
      if (error) {
        logger.error("prayer texts failed to load", { route: "/api/entries/draft", userId: b.userId, meta: { project_id: b.project.id }, error });
        return NextResponse.json({ error: "Couldn't load your prayers. Try again." }, { status: 500 });
      }
      for (const r of (data ?? []) as { chapter_id: string; version: number; content: string; generation_params: unknown }[]) {
        const list = versions.get(r.chapter_id) ?? versions.set(r.chapter_id, []).get(r.chapter_id)!;
        list.push({ version: r.version, content: r.content, stamp: readStamp(r.generation_params) });
      }
    }
  }
  const mode = isMode(b.project.entry_mode) ? b.project.entry_mode : "keep";
  return { mode, feel: readFeel(b.project.entry_feel), entries: b.entries.map((e) => draftEntry(e, mode, versions.get(e.id) ?? [])) };
}

export const batches = (list: DraftEntry[], target: number): DraftEntry[][] => {
  const out: DraftEntry[][] = [];
  for (let rest = list; rest.length; ) {
    const batch = takeBatch(rest, target);
    out.push(batch);
    rest = rest.slice(batch.length);
  }
  return out;
};

export function draftView(b: Book, d: Draft): DraftView {
  const target = targetWords(b);
  const next = nextUp(d.entries, d.feel);
  const sizes = batches(next, target).map((x) => x.map((e) => ({ words: expectedWords(e, target), own: e.own ? countWords(e.own) : 0 })));
  return {
    title: b.project.title,
    mode: d.mode,
    freedom: b.project.creative_freedom ?? 50,
    feel: d.feel,
    entries: d.entries.map(({ ready: _r, version: _v, ...e }, i) => ({ ...e, edges: e.how === "as_is" && !e.edited ? edgesOf(b.transcripts, b.entries[i].source_spans ?? []) : null })),
    samples: samplesOf(d.entries, d.feel).map((e) => e.id),
    left: toWrite(d.entries).length,
    next: next.length,
    ink: expectedInk(sizes, inkMeterV2()),
    settle: d.entries.filter((e) => e.ready).length,
  };
}

/** The page after a change, read fresh. */
export async function freshDraft(b: Book): Promise<NextResponse> {
  const again = await loadBook(b.db, b.userId, b.project.id);
  if (again instanceof NextResponse) return again;
  const d = await loadDraft(again);
  return d instanceof NextResponse ? d : NextResponse.json(draftView(again, d));
}

export interface NewText { entry: DraftEntry; content: string; stamp: Omit<EntryStamp, "how" | "source"> }

/** Save texts as new versions, and the Ink for them in the same step. Returns how many were kept. */
export async function saveTexts(b: Book, texts: NewText[], charge: object | null): Promise<number> {
  if (!texts.length) return 0;
  const spans = new Map(b.entries.map((e) => [e.id, e.source_spans]));
  const { data, error } = await b.db.rpc("save_entry_texts", {
    p_project_id: b.project.id, p_user_id: b.userId, p_charge: charge,
    p_texts: texts.map(({ entry: e, content, stamp }) => ({
      id: e.id, how: e.how, spans: spans.get(e.id) ?? null, version: e.version, content, words: countWords(content),
      params: { entry: { how: e.how, source: e.own, ...stamp } },
    })),
  });
  if (error) throw error;
  return Number(data);
}

/** Put in place what needs no writing. The author's words are copied here from where they
 *  were said: no model, no Ink, exactly as they are. */
export const settle = (b: Book, d: Draft) =>
  saveTexts(b, d.entries.filter((e) => e.ready).map((entry) => ({ entry, content: entry.ready!, stamp: entry.how === "as_is" ? {} : { reused: true as const } })), null);
