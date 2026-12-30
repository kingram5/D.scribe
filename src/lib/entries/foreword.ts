/** The foreword of a book of prayers: about its themes, never about chapters. */
import type { createServerClient } from "@/lib/supabase";

export async function forewordOutline(db: ReturnType<typeof createServerClient>, projectId: string): Promise<string> {
  const { data, error } = await db.from("chapters").select("title, theme").eq("project_id", projectId).gt("chapter_number", 0).order("chapter_number");
  if (error) throw error;
  const themes = new Map<string, string[]>();
  for (const e of (data ?? []) as { title: string; theme: string | null }[]) {
    const name = e.theme ?? "On their own";
    themes.set(name, [...(themes.get(name) ?? []), e.title]);
  }
  return [...themes].map(([name, titles]) => `${name}: ${titles.slice(0, 12).join("; ")}${titles.length > 12 ? ` and ${titles.length - 12} more` : ""}`).join("\n");
}

export const forewordAsk = (book: { title: string; audience?: string | null }, themes: string): string => `Write a foreword for a book of short prayers titled "${book.title}" aimed at a ${book.audience || "General"} audience.

The prayers, by theme:
${themes}

The foreword should:
- Welcome the reader and set the tone
- Say what kind of moments these prayers are for, without listing them one by one
- Tell the reader they can open the book anywhere
- Be warm, inviting, and written in my own voice (first person)

Never invent anything about me: no stories, names, places or events. Never call the prayers chapters.
Keep it tight: 250-400 words total. Write the full foreword now.`;
