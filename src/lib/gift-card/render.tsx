// The gift card picture (BMO 2026-12-20, Kyle's pick A5, tg 17177 / 17195).
//
// Three pictures, one design:
//  - "card":  the full scene (backdrop, the book, the bookplate). Shared, emailed, saved.
//  - "cover": the flat front cover, for the right half of the printed fold-over card.
//  - "plate": the flat bookplate (message, code, QR), for the left half of the print.
//
// The static art is baked by scripts/gift-card-art.mjs; this file only lays the
// giftee's name, the message, the from line, the code and the QR over it, at the
// spots in layout.json. The picture shows the code, so it is only ever served to
// someone holding the gift's Stripe session id (src/app/api/gift/card/route.ts).
//
// Server only: reads the art and fonts from disk (next.config.ts
// outputFileTracingIncludes ships them with the routes that render).

import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import layout from "./layout.json";
import { fitMessage, fitName, type MessageFit, type NameFit } from "./fit";
import { qrDataUri } from "./qr";
import { formatGiftCode, giftRedeemUrl } from "@/lib/gift-rules";

export type GiftCardVariant = "card" | "cover" | "plate";
export const GIFT_CARD_VARIANTS: readonly GiftCardVariant[] = ["card", "cover", "plate"];

export type GiftCardInput = {
  code: string;
  toName?: string | null;
  fromName?: string | null;
  message?: string | null;
  siteUrl: string;
};

const INK = "#2C2419";
const SOFT = "#5C5345";
const GOLD_GRADIENT = "linear-gradient(180deg, #F7E7B4 0%, #E0B45C 40%, #B07F2E 62%, #F1D894 100%)";
const ASSET_DIR = path.join(process.cwd(), "src", "assets", "gift-card");

type Font = { name: string; data: Buffer; weight: 400 | 500; style: "normal" | "italic" };
type Assets = { fonts: Font[]; art: Record<GiftCardVariant, string> };

let assets: Promise<Assets> | null = null;

async function loadAssets(): Promise<Assets> {
  const read = (p: string) => readFile(path.join(ASSET_DIR, p));
  const font = async (name: string, file: string, weight: 400 | 500, style: "normal" | "italic"): Promise<Font> => ({
    name,
    data: await read(`fonts/${file}`),
    weight,
    style,
  });
  const jpg = async (file: string) => `data:image/jpeg;base64,${(await read(file)).toString("base64")}`;
  const [fonts, card, cover, plate] = await Promise.all([
    Promise.all([
      font("Playfair Display", "playfair-italic-500-latin.woff", 500, "italic"),
      font("Playfair Display", "playfair-italic-500-latin-ext.woff", 500, "italic"),
      font("Playfair Display", "playfair-italic-400-latin.woff", 400, "italic"),
      font("Playfair Display", "playfair-italic-400-latin-ext.woff", 400, "italic"),
      font("Manrope", "manrope-500-latin.woff", 500, "normal"),
      font("Manrope", "manrope-500-latin-ext.woff", 500, "normal"),
      font("Geist Mono", "geist-mono-500-latin.woff", 500, "normal"),
    ]),
    jpg("card-base.jpg"),
    jpg("cover-base.jpg"),
    jpg("plate-base.jpg"),
  ]);
  return { fonts, art: { card, cover, plate } };
}

function getAssets(): Promise<Assets> {
  if (!assets) {
    assets = loadAssets().catch((err) => {
      assets = null; // a failed read shouldn't stick for the life of the instance
      throw err;
    });
  }
  return assets;
}

export function giftCardSize(variant: GiftCardVariant): { width: number; height: number } {
  if (variant === "cover") return { width: layout.cover.width, height: layout.cover.height };
  if (variant === "plate") {
    const k = layout.plate.printScale;
    return { width: layout.plate.width * k, height: layout.plate.height * k };
  }
  return { width: layout.card.width, height: layout.card.height };
}

function NameBlock({ fit, box }: { fit: NameFit; box: { left: number; top: number; width: number; height: number } }) {
  return (
    <div
      style={{
        position: "absolute",
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          maxWidth: box.width,
          textAlign: "center",
          justifyContent: "center",
          fontFamily: "Playfair Display",
          fontStyle: "italic",
          fontWeight: 500,
          fontSize: fit.fontSize,
          lineHeight: fit.lineHeight,
          wordBreak: "break-word",
          backgroundImage: GOLD_GRADIENT,
          backgroundClip: "text",
          color: "transparent",
          // Room for Playfair's italic swashes, which hang past the glyph box.
          padding: `0 ${Math.round(fit.fontSize * 0.08)}px`,
        }}
      >
        {fit.text}
      </div>
    </div>
  );
}

/** Everything that changes on the bookplate, at scale k (1 on the card, 2 for print). */
function PlateOverlay({ k, left, top, msg, code, qr }: { k: number; left: number; top: number; msg: MessageFit; code: string; qr: string }) {
  const P = layout.plate;
  return (
    <div style={{ position: "absolute", left, top, width: P.width * k, height: P.height * k, display: "flex" }}>
      <div
        style={{
          position: "absolute",
          left: P.message.left * k,
          top: P.message.top * k,
          width: P.message.width * k,
          height: P.message.height * k,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            maxWidth: P.message.width * k,
            textAlign: "center",
            justifyContent: "center",
            fontFamily: "Playfair Display",
            fontStyle: "italic",
            fontWeight: 400,
            fontSize: msg.fontSize * k,
            lineHeight: msg.lineHeight,
            color: INK,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {msg.text}
        </div>
        {msg.from && (
          <div
            style={{
              display: "flex",
              marginTop: 8 * k,
              fontFamily: "Manrope",
              fontWeight: 500,
              fontSize: msg.fromSize * k,
              lineHeight: 1.4,
              color: SOFT,
              whiteSpace: "nowrap",
            }}
          >
            {msg.from}
          </div>
        )}
      </div>
      <div
        style={{
          position: "absolute",
          left: P.codeLeft * k,
          top: P.codeTop * k,
          display: "flex",
          fontFamily: "Geist Mono",
          fontWeight: 500,
          fontSize: 32 * k,
          letterSpacing: 2.2 * k,
          lineHeight: 1.2,
          color: INK,
        }}
      >
        {code}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- Satori draws plain img only */}
      <img src={qr} width={P.qr.size * k} height={P.qr.size * k} style={{ position: "absolute", left: P.qr.left * k, top: P.qr.top * k }} alt="" />
    </div>
  );
}

function scene(variant: GiftCardVariant, input: GiftCardInput, art: string) {
  const code = formatGiftCode(input.code);
  const size = giftCardSize(variant);
  const base = (
    // eslint-disable-next-line @next/next/no-img-element -- Satori draws plain img only
    <img src={art} width={size.width} height={size.height} style={{ position: "absolute", left: 0, top: 0 }} alt="" />
  );

  if (variant === "cover") {
    const V = layout.cover;
    return (
      <div style={{ width: size.width, height: size.height, display: "flex", position: "relative" }}>
        {base}
        <NameBlock fit={fitName(input.toName, V.name)} box={V.name} />
      </div>
    );
  }

  const msg = fitMessage(input.message, input.fromName, layout.plate.message);
  const qr = qrDataUri(giftRedeemUrl(input.siteUrl, input.code));

  if (variant === "plate") {
    return (
      <div style={{ width: size.width, height: size.height, display: "flex", position: "relative" }}>
        {base}
        <PlateOverlay k={layout.plate.printScale} left={0} top={0} msg={msg} code={code} qr={qr} />
      </div>
    );
  }

  const K = layout.card;
  const B = K.book;
  return (
    <div style={{ width: size.width, height: size.height, display: "flex", position: "relative" }}>
      {base}
      <div
        style={{
          position: "absolute",
          left: B.left,
          top: B.top,
          width: B.width,
          height: B.height,
          display: "flex",
          transform: `rotate(${B.rotateDeg}deg)`,
        }}
      >
        <div style={{ position: "absolute", left: K.coverLeft, top: 0, width: K.coverWidth, height: B.height, display: "flex" }}>
          <NameBlock fit={fitName(input.toName, K.name)} box={K.name} />
          <PlateOverlay k={1} left={K.plateLeft} top={K.plateTop} msg={msg} code={code} qr={qr} />
        </div>
      </div>
    </div>
  );
}

/** The card as an ImageResponse (a PNG Response). */
export async function renderGiftCard(input: GiftCardInput, variant: GiftCardVariant = "card", headers?: Record<string, string>): Promise<ImageResponse> {
  const { fonts, art } = await getAssets();
  return new ImageResponse(scene(variant, input, art[variant]), {
    ...giftCardSize(variant),
    fonts,
    headers,
  });
}

/** The card as PNG bytes (email attachments, tests). */
export async function renderGiftCardPng(input: GiftCardInput, variant: GiftCardVariant = "card"): Promise<Buffer> {
  const res = await renderGiftCard(input, variant);
  return Buffer.from(await res.arrayBuffer());
}
