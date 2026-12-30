import { askAboutPicture, type PictureAnswer } from "@/lib/claude-next";

/**
 * Server only. A page photographed sideways reads far worse, and the photo
 * often doesn't say which way up it is, so a small copy goes to a small model
 * first: which edge is the top of the writing nearest?
 */

export const TOP_EDGE_MODEL = "claude-haiku-5-5";
/** Its list price, $ per million tokens, for the cost log only. */
export const TOP_EDGE_USD_PER_MTOK = { in: 0.1, out: 0.5 };
const TOP_EDGE_REQUEST = "Which edge of this picture is the TOP of the writing closest to? Answer with one word: top, right, bottom or left.";
const TOP_EDGE_TIMEOUT_MS = 12_000;

/** Degrees clockwise. */
export type Turn = 0 | 90 | 180 | 270;
export const isTurn = (v: unknown): v is Turn => v === 0 || v === 90 || v === 180 || v === 270;

const TO_UPRIGHT = new Map<string, Turn>([["top", 0], ["right", 270], ["bottom", 180], ["left", 90]]);

/** "**Top**." is top. Anything but one of the four words is no answer. */
export function turnFor(answer: string): Turn | null {
  return TO_UPRIGHT.get(answer.toLowerCase().replace(/[^a-z]+/g, " ").trim()) ?? null;
}

/**
 * The page the right way up. The writer's own turn wins, and no question is
 * asked. When the check fails or answers oddly the page is read as it came:
 * this must never be the reason a page can't be read.
 */
export async function straighten(jpegBase64: string, own?: Turn): Promise<{ picture: string; turned: Turn; check?: PictureAnswer["usage"]; problem?: string }> {
  let check: PictureAnswer["usage"] | undefined;
  try {
    // Loaded here, not at the top: if the picture library can't start on a server, pages are still read.
    const { default: sharp } = await import("sharp");
    const bytes = Buffer.from(jpegBase64, "base64");
    let turn = own;
    if (turn === undefined) {
      const small = await sharp(bytes).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
      const answer = await askAboutPicture(small.toString("base64"), TOP_EDGE_REQUEST, { model: TOP_EDGE_MODEL, maxTokens: 1500, timeoutMs: TOP_EDGE_TIMEOUT_MS });
      check = answer.usage;
      const found = turnFor(answer.text);
      if (found === null) return { picture: jpegBase64, turned: 0, check, problem: `odd answer: ${answer.text.slice(0, 60)}` };
      turn = found;
    }
    if (turn === 0) return { picture: jpegBase64, turned: 0, check };
    return { picture: (await sharp(bytes).rotate(turn).jpeg({ quality: 90 }).toBuffer()).toString("base64"), turned: turn, check };
  } catch (error) {
    return { picture: jpegBase64, turned: 0, check, problem: String((error as Error)?.message ?? error).slice(0, 200) };
  }
}
