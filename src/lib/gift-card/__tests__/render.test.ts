// Renders the gift card through the production renderer (next/og) and reads the
// QR back with jsqr. Set GIFT_CARD_RENDER_DIR to also save each fixture as a PNG
// for a look by eye (BMO compares them to the A5 mockup Kyle picked).
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import jsQR from "jsqr";
import { renderGiftCardPng, type GiftCardVariant } from "@/lib/gift-card/render";
import { giftRedeemUrl } from "@/lib/gift-rules";

const SITE = "https://www.d-scribe.app";
const OUT = process.env.GIFT_CARD_RENDER_DIR;

const FIXTURES = {
  "short-name-default-message": { code: "7KQ2M9XHTR4C", toName: "Harold", fromName: "Tom and Ellie", message: null },
  "name-80": {
    code: "Q8ZT3KWM5RXA",
    toName: "Maximiliana Alexandrina Bartholomew-Fitzgerald de la Montaigne-Worthingtons, Sr.",
    fromName: "Your grandchildren Ava, Ben, Cole, Dani, Eli, Finn, Gus, Hal and little Ivy too!",
    message: "Merry Christmas!",
  },
  "message-300-multiline": {
    code: "HV2N7PDKJ4TF",
    toName: "Dad",
    fromName: "Sarah",
    message:
      "Dad,\nEvery Christmas you tell the one about the snowstorm in '78 and the borrowed tractor.\n\nWe laugh every time, and every time I think: someone should write these down.\nSo this year, you will.\nStart with the tractor. Then the diner. Then Mom. Then the dog who rode shotgun.\nLove you always,\nyour Sam",
  },
  "blank-message": { code: "M3RJ8WQK2ZNB", toName: "Grandma June", fromName: null, message: "" },
  "accents-emoji": { code: "T5KP9XB2HWQR", toName: "Zoë Ångström-Núñez 🎄", fromName: "Søren & Chloé", message: "Joyeux Noël 🎁 Ça va être génial." },
} as const;

async function decodeQr(png: Buffer, region?: { left: number; top: number; width: number; height: number }): Promise<string | null> {
  let img = sharp(png);
  if (region) img = img.extract(region);
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height)?.data ?? null;
}

describe("gift card renderer", () => {
  it("fixtures hit the form's limits (80-char names, 300-char message)", () => {
    expect(Array.from(FIXTURES["name-80"].toName)).toHaveLength(80);
    expect(Array.from(FIXTURES["name-80"].fromName)).toHaveLength(80);
    expect(Array.from(FIXTURES["message-300-multiline"].message)).toHaveLength(300);
  });

  for (const [name, f] of Object.entries(FIXTURES)) {
    it(`renders ${name} as a 1200x1500 PNG whose QR opens the redeem page`, async () => {
      const png = await renderGiftCardPng({ ...f, siteUrl: SITE }, "card");
      const meta = await sharp(png).metadata();
      expect(meta.format).toBe("png");
      expect([meta.width, meta.height]).toEqual([1200, 1500]);
      // The QR sits on the bookplate's white tile, bottom right of the book.
      expect(await decodeQr(png, { left: 560, top: 860, width: 420, height: 400 })).toBe(giftRedeemUrl(SITE, f.code));
      if (OUT) fs.writeFileSync(path.join(OUT, `${name}.png`), png);
    }, 30_000);
  }

  for (const variant of ["cover", "plate"] as GiftCardVariant[]) {
    it(`renders the print ${variant}`, async () => {
      const f = FIXTURES["short-name-default-message"];
      const png = await renderGiftCardPng({ ...f, siteUrl: SITE }, variant);
      const meta = await sharp(png).metadata();
      expect(meta.format).toBe("png");
      expect([meta.width, meta.height]).toEqual(variant === "cover" ? [1100, 1700] : [1256, 1000]);
      if (variant === "plate") expect(await decodeQr(png)).toBe(giftRedeemUrl(SITE, f.code));
      if (OUT) fs.writeFileSync(path.join(OUT, `print-${variant}.png`), png);
    }, 30_000);
  }
});
