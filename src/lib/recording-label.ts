/**
 * A recording's name as the author would say it. Uploads keep their own file
 * name; the names the app makes up (a YouTube link, "brainstorm-2026-09-21T02:24:22",
 * "recording-2026-12-25T19-20-58.m4a") mean nothing to them.
 */
export function recordingLabel(fileName: string | null | undefined): string {
  const name = (fileName || "").trim();
  if (!name) return "your recording";
  if (/^https?:\/\//i.test(name)) return /youtu\.?be/i.test(name) ? "your YouTube video" : "your linked recording";

  // Both are stamped in UTC when made; show the author's own day.
  const made = /^(brainstorm|recording)-(\d{4}-\d\d-\d\d)T(\d\d)[:-](\d\d)[:-](\d\d)/.exec(name);
  if (made) {
    const at = new Date(`${made[2]}T${made[3]}:${made[4]}:${made[5]}Z`);
    const day = Number.isNaN(at.getTime()) ? "" : `${at.toLocaleDateString("en-US", { month: "short", day: "numeric" })} `;
    return made[1] === "brainstorm" ? `your ${day}talk with T.H.E.O.` : `your ${day}recording`;
  }

  if (name.length <= 40) return name;
  return `${name.slice(0, 26).trimEnd()}…${name.slice(-10).trimStart()}`;
}
