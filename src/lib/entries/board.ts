/** The board's shape: themes in reading order, with their prayers and open ideas. Pure. */
import type { EntryIdea } from "@/lib/entries/ideas";

export interface BoardEntry { id: string; title: string; theme: string | null; words: string | null }
export interface BoardTheme { name: string | null; entries: BoardEntry[]; ideas: EntryIdea[] }
export type Order = { id: string; theme: string | null }[];

/** Themes stand where their first prayer does; a theme with only ideas comes last. */
export function boardThemes(entries: BoardEntry[], ideas: EntryIdea[]): BoardTheme[] {
  const themes = new Map<string | null, BoardTheme>();
  const at = (name: string | null) => themes.get(name) ?? themes.set(name, { name, entries: [], ideas: [] }).get(name)!;
  for (const e of entries) at(e.theme).entries.push(e);
  for (const i of ideas) at(i.theme).ideas.push(i);
  return [...themes.values()];
}

/** The theme by this name, however the author typed it: capitals and spaces don't count. */
export function themeNamed(themes: BoardTheme[], name: string): BoardTheme | undefined {
  const key = (s: string | null) => s?.replace(/\s+/g, "").toLowerCase();
  return themes.find((t) => t.name === name) ?? themes.find((t) => key(t.name) === key(name));
}

const orderOf = (themes: BoardTheme[]): Order => themes.flatMap((t) => t.entries.map((e) => ({ id: e.id, theme: t.name })));

export function moveTheme(themes: BoardTheme[], from: number, to: number): Order | null {
  if (!themes[from]?.entries.length || !themes[to]?.entries.length) return null;
  const next = [...themes];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return orderOf(next);
}

export const renameTheme = (themes: BoardTheme[], from: string | null, to: string): Order =>
  orderOf(themes).map((o) => (o.theme === from ? { ...o, theme: to } : o));

/** To another theme (at its end; one that isn't there yet is made, last), or one place up or down inside its own. */
export function moveEntry(themes: BoardTheme[], id: string, to: { theme: string } | { by: -1 | 1 }): Order | null {
  const next = themes.map((t) => ({ ...t, entries: [...t.entries] }));
  const home = next.find((t) => t.entries.some((e) => e.id === id));
  if (!home) return null;
  const i = home.entries.findIndex((e) => e.id === id);
  if ("by" in to) {
    const j = i + to.by;
    if (j < 0 || j >= home.entries.length) return null;
    [home.entries[i], home.entries[j]] = [home.entries[j], home.entries[i]];
    return orderOf(next);
  }
  const name = to.theme.replace(/\s+/g, " ").trim();
  let target = themeNamed(next, name);
  if (!name || target === home) return null;
  if (!target) next.push((target = { name, entries: [], ideas: [] }));
  target.entries.push(...home.entries.splice(i, 1));
  return orderOf(next);
}
