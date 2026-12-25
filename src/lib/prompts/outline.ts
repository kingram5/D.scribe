import { Audience, VoiceProfile } from "@/types";
import { outlineProfileBlock } from "@/lib/audience-profiles";

export const OUTLINE_SYSTEM = `You are a book editor who transforms spoken content into well-structured book outlines. You understand narrative arc, chapter flow, and how to organize ideas for a reading audience.`;

export function outlinePrompt(
  keyPoints: { title: string; summary: string }[],
  numChapters: number,
  audience: Audience,
  projectTitle: string,
  voiceProfile?: VoiceProfile | null
): string {
  const pointsList = keyPoints
    .map((kp, i) => `${i + 1}. ${kp.title}: ${kp.summary}`)
    .join("\n");

  let prompt = `Create a book outline with EXACTLY ${numChapters} chapters from these key points.

Key Points:
${pointsList}

Target Audience: ${audience}
Book Title: ${projectTitle}`;

  if (voiceProfile) {
    prompt += `\nVoice Profile: ${voiceProfile.tone}, ${voiceProfile.vocabulary_level}`;
  }

  prompt += `

For each chapter, provide:
- title: Compelling chapter title that fits the author's voice
- summary: 1-2 punchy, reader-facing sentences that capture what the reader gets from this chapter and why it matters — written to make them want to read it, not a dry table-of-contents line
- key_point_ids: Which key points (by number) belong in this chapter
- narrative_arc: How this chapter connects to the previous and next

Guidelines:
- CRITICAL: Return EXACTLY ${numChapters} chapters. Not ${numChapters - 1}, not ${numChapters + 1}. The author chose this number; group the key points to fit it.
- CRITICAL: Each key point number must appear in exactly ONE chapter's key_point_ids array. Never repeat a key point number across multiple chapters.
- Every key point must be assigned to some chapter — do not leave any unassigned.
- Chapters should have roughly equal weight
- The sequence should have a natural narrative arc
- The first chapter should hook the reader
- The last chapter should close with a call to action or reflection

Return valid JSON array of EXACTLY ${numChapters} objects: [{title, summary, key_point_ids: number[], narrative_arc}]
No markdown fencing.
Double-check your output before returning: count your chapters (must be ${numChapters}) and ensure no key_point_id number appears in more than one chapter's array.`;

  prompt += outlineProfileBlock(audience);

  return prompt;
}

export function sortPointsPrompt(
  points: { title: string; summary: string }[],
  chapters: { chapter_number: number; title: string; summary: string; points: string[] }[],
  audience: Audience,
  projectTitle: string,
  voiceProfile?: VoiceProfile | null
): string {
  const chapterList = chapters
    .map((c) => `Ch ${c.chapter_number}: ${c.title}\n  ${c.summary}${c.points.length ? `\n  Already covers: ${c.points.join("; ")}` : ""}`)
    .join("\n");
  const pointList = points.map((kp, i) => `${i + 1}. ${kp.title}: ${kp.summary}`).join("\n");

  let prompt = `An author added new material to a book that already has an outline. Decide where each new key point belongs.

EXISTING CHAPTERS:
${chapterList}

NEW KEY POINTS:
${pointList}

Target Audience: ${audience}
Book Title: ${projectTitle}`;

  if (voiceProfile) {
    prompt += `\nVoice Profile: ${voiceProfile.tone}, ${voiceProfile.vocabulary_level}`;
  }

  prompt += `

Rules:
- Put a point in an existing chapter when it supports, deepens or illustrates what that chapter is about. This is the first choice.
- Do not force a fit. A point about something no chapter covers goes in a new chapter.
- Group those leftover points into as few new chapters as make sense, about one for every three points. If every point fits an existing chapter, new_chapters is an empty array.
- Never rename or change an existing chapter.
- Every point number from 1 to ${points.length} appears exactly once: either in placements or in one new chapter's key_point_ids.

For each new chapter: a title that fits the author's voice, a summary of 1-2 reader-facing sentences, its key_point_ids (point numbers), and narrative_arc (how it follows the chapters before it).

Return valid JSON only, no markdown fencing:
{"placements":[{"point":1,"chapter":2}],"new_chapters":[{"title":"","summary":"","key_point_ids":[3],"narrative_arc":""}]}`;

  prompt += outlineProfileBlock(audience);

  return prompt;
}
