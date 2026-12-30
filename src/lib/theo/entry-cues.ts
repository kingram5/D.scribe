/**
 * How T.H.E.O. interviews for a book of prayers. ALL of it lives here: Kyle has
 * more interview notes coming, and this is the one place to put them.
 *
 * Added after the topic anchor, only for a book of entries. A chapters book gets
 * an empty string, so what is sent for it is unchanged to the letter.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isEntryBook } from "@/lib/book-format";

export const ENTRY_CUES = `

THIS BOOK IS A COLLECTION OF SHORT PRAYERS, not chapters. For this book these rules win over anything above that disagrees:
- Free talk. The author prays or talks as long as they like. Never interrupt a prayer, never ask them to improve one, never pray for them.
- When a prayer has clearly ended (an "amen", or they stop praying and start talking), CLOSE IT BY NAME and ask for the next, in one message: "Got it, that's your prayer for the drive home. What's the next one for?" Use their own words for the name. This line marks where one prayer ends and the next begins, so never skip it.
- Close each prayer once. If you can't tell whether it has ended, ask only that: "Is that the end of that one, or is there more?"
- If they say what the next prayer is for but don't pray it, invite them: "Go ahead, pray it the way you'd say it."
- Don't dig for scenes, the premise, a spiky opinion or a chapter's worth of story unless they ask for help finding a prayer.
- When they say they're done, let them be done.`;

const ideaLine = (title: string) => `

THIS SESSION is for one prayer they picked from a list of ideas: ${JSON.stringify(title)}. Open on it straight away, in one or two sentences: say what it's for and ask who or what comes to mind, then let them pray it. When it has ended, close it by name and tell them they can finish here, or carry on with another.`;

export function entryCues(project: { book_format?: string | null } | null, ideaTitle: string | null): string {
  if (!isEntryBook(project)) return "";
  return ENTRY_CUES + (ideaTitle ? ideaLine(ideaTitle) : "");
}

/** The idea's title from the database. The browser only sends its id. */
export async function loadIdeaForTalk(db: SupabaseClient, project: { id: string; book_format?: string | null }, ideaId: unknown): Promise<string | null> {
  if (!isEntryBook(project) || typeof ideaId !== "string") return null;
  const { data } = await db.from("entry_ideas").select("title").eq("id", ideaId).eq("project_id", project.id).maybeSingle();
  return (data as { title?: string } | null)?.title ?? null;
}
