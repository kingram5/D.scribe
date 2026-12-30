import { DocumentError } from "./errors";
import { SCAN_LIMITS } from "./scan";
import { DOCUMENT_LIMITS } from "./text";

/** Turns the author's photo upright and shrinks it, in their own browser. Browser only. */

/**
 * The JPEG that gets read, or null when every part of it is the same color.
 * That is an empty page, or a picture the PDF reader couldn't draw; either way
 * there is nothing to read, so it is never sent.
 */
export async function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const flat = isFlat(canvas);
  let blob: Blob | null = null;
  for (const quality of flat ? [] : [0.85, 0.6]) {
    blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= SCAN_LIMITS.maxPictureBytes) break;
  }
  // iPhones keep a canvas's memory until it is made small.
  canvas.width = canvas.height = 0;
  if (!flat && (!blob || blob.size > SCAN_LIMITS.maxPictureBytes)) throw new DocumentError("bad_picture");
  return blob;
}

function isFlat(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 4; i < data.length; i += 4) {
    if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 24) return false;
  }
  return true;
}

export async function preparePhoto(file: File): Promise<Blob | null> {
  if (file.size === 0) throw new DocumentError("bad_picture");
  if (file.size > DOCUMENT_LIMITS.maxFileBytes) throw new DocumentError("photo_too_big");
  const url = URL.createObjectURL(file);
  try {
    // An <img> is drawn the way up its camera data says. Older browsers don't do that for a bitmap.
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, SCAN_LIMITS.maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // see-through PNGs would come out black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await toJpeg(canvas);
  } catch (err) {
    if (err instanceof DocumentError) throw err;
    throw new DocumentError(/\.hei[cf]$/i.test(file.name) || /hei[cf]/i.test(file.type) ? "heic" : "bad_picture");
  } finally {
    URL.revokeObjectURL(url);
  }
}
