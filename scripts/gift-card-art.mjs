// Bakes the static art for the gift card (BMO 2026-12-20, Kyle tg 17195 "build cards").
//
// The card is Kyle's pick A5: a teal cloth hardcover on a warm, string-lit backdrop,
// with a bookplate holding the code. The production renderer (next/og, Satori) can't
// draw blur, noise filters or drop shadows, so everything that never changes is
// drawn once here in real Chrome and saved as an image. src/lib/gift-card/render.tsx
// then lays only the name, message, from line, code and QR over it, at the spots in
// src/lib/gift-card/layout.json.
//
// Run from the repo root (needs Chrome and an internet connection for the fonts):
//   node scripts/gift-card-art.mjs
// Writes src/assets/gift-card/{card-base.jpg, cover-base.jpg, plate-base.jpg}.
// Rebuild after any change to layout.json or to the static wording below
// (e.g. GIFT_DAYS in src/lib/gift-rules.ts: "30 days of D.scribe Premium").

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

const root = process.cwd();
const L = JSON.parse(fs.readFileSync(path.join(root, "src/lib/gift-card/layout.json"), "utf8"));
const outDir = path.join(root, "src/assets/gift-card");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "gift-card-art-"));
const chrome =
  process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");

const C = { ink: "#2C2419", soft: "#5C5345", copper: "#C17A47" };
const fonts = `<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;1,500&family=Manrope:wght@400;700&display=block" rel="stylesheet">`;
const GOLD =
  "background:linear-gradient(180deg,#F7E7B4 0%,#E0B45C 40%,#B07F2E 62%,#F1D894 100%);-webkit-background-clip:text;background-clip:text;color:transparent";
const noiseUrl = (a) =>
  `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='260' height='260'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .35 0 0 0 0 .27 0 0 0 0 .18 0 0 0 ${a} 0'/></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>")`;
const noiseCss = [7, 16].map((k) => `.n${k}{background-image:${noiseUrl(k / 100)}}`).join("");

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bulbs = ["#C0392B", "#F3D58A", "#2E6B45", "#E8A06A"];

function backdrop(W, H) {
  let s = `<div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 40%,#53391f 0%,#2e2013 48%,#1a120a 100%)"></div>`;
  for (let i = 0; i < 9; i++)
    s += `<div style="position:absolute;left:${rnd() * W - 120}px;top:${rnd() * H - 120}px;width:${160 + rnd() * 220}px;height:${160 + rnd() * 220}px;border-radius:50%;background:${["#f0b45c", "#e08a4a", "#f6d58f"][i % 3]};opacity:${0.05 + rnd() * 0.08};filter:blur(${30 + rnd() * 30}px)"></div>`;
  s += `<svg width="${W}" height="140" style="position:absolute;left:0;top:0"><path d="M-10 40 Q ${W / 2} 120 ${W + 10} 30" stroke="#5a4632" stroke-width="2" fill="none"/>`;
  for (let i = 0; i < 14; i++) {
    const t = (i + 0.5) / 14;
    const x = t * W;
    const y = (1 - t) ** 2 * 40 + 2 * (1 - t) * t * 120 + t * t * 30 + 10;
    const c = bulbs[i % 4];
    s += `<circle cx="${x}" cy="${y}" r="26" fill="${c}" opacity=".16"/><circle cx="${x}" cy="${y}" r="9" fill="${c}"/>`;
  }
  s += "</svg>";
  for (let i = 0; i < 80; i++) {
    const r = 2 + rnd() * 6;
    s += `<div style="position:absolute;left:${rnd() * W}px;top:${rnd() * H}px;width:${r}px;height:${r}px;border-radius:50%;background:#f6ead2;opacity:${0.2 + rnd() * 0.55};filter:blur(${r > 6 ? 1.5 : 0}px)"></div>`;
  }
  return s;
}

const page = (W, H, body, bg = "transparent") =>
  `<!doctype html><html><head><meta charset="utf-8">${fonts}<style>html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${bg}}*{box-sizing:border-box}${noiseCss}</style></head><body>${body}</body></html>`;

const centered = (top, css, text) =>
  `<div style="position:absolute;left:0;right:0;top:${top}px;text-align:center;${css}">${text}</div>`;

// The bookplate with only its fixed parts: the message, from line, code and QR are drawn by the renderer.
function plate(P, { shadow, radius }) {
  return `<div class="n7" style="position:absolute;left:0;top:0;width:${P.width}px;height:${P.height}px;background-color:#F6EEDC;border-radius:${radius}px;${shadow ? "box-shadow:0 6px 16px rgba(0,0,0,.35);" : ""}color:${C.ink}">
    <div style="position:absolute;inset:10px;border:1.5px solid ${C.copper};border-radius:3px"></div>
    ${centered(P.labelTop, `font:700 12px Manrope;letter-spacing:.34em;color:${C.copper}`, "EX LIBRIS · A GIFT")}
    <div style="position:absolute;left:${P.codeLeft}px;top:${P.codeLabelTop}px;font:700 12px Manrope;letter-spacing:.28em;color:${C.copper}">GIFT CODE</div>
    <div style="position:absolute;left:${P.codeLeft}px;top:${P.detailTop}px;font:400 15px/1.5 Manrope;color:${C.soft}">30 days of D.scribe Premium<br>d-scribe.app/redeem</div>
    <div style="position:absolute;left:${P.qrTile.left}px;top:${P.qrTile.top}px;width:${P.qrTile.size}px;height:${P.qrTile.size}px;background:#fff;border-radius:12px;border:1px solid #e6dfd2"></div>
    <div style="position:absolute;left:${P.qrTile.left}px;width:${P.qrTile.size}px;top:${P.qrLabelTop}px;text-align:center;font:700 13px Manrope;letter-spacing:.16em;color:${C.ink}">SCAN TO REDEEM</div>
  </div>`;
}

function cardHtml() {
  const K = L.card;
  const B = K.book;
  const P = L.plate;
  const body = `${backdrop(K.width, K.height)}
  <div style="position:absolute;left:${B.left}px;top:${B.top}px;width:${B.width}px;height:${B.height}px;transform:rotate(${B.rotateDeg}deg);filter:drop-shadow(0 40px 60px rgba(0,0,0,.6))">
    <div style="position:absolute;left:0;top:0;width:60px;height:100%;background:linear-gradient(90deg,#0c2a2b,#1b4a4b 60%,#123a3b);border-radius:8px 0 0 8px"></div>
    <div style="position:absolute;left:${K.coverLeft}px;top:0;width:${K.coverWidth}px;height:100%;background:radial-gradient(ellipse at 40% 25%,#245c5c,#163f40 70%);border-radius:0 10px 10px 0;overflow:hidden">
      <div class="n16" style="position:absolute;inset:0"></div>
      <div style="position:absolute;inset:30px;border:2px solid #D9A84E;opacity:.85"></div>
      <div style="position:absolute;inset:40px;border:1px solid #D9A84E;opacity:.5"></div>
      ${centered(K.eyebrowTop, `font:700 14px Manrope;letter-spacing:.42em;${GOLD}`, "THE STORIES OF")}
      ${centered(K.subtitleTop, "font:400 26px 'Playfair Display';color:#E9DDBF", "A book waiting to be written")}
      ${centered(K.starsTop, `font:20px serif;${GOLD}`, "✦ ✦ ✦")}
      <div style="position:absolute;left:${K.plateLeft}px;top:${K.plateTop}px;width:${P.width}px;height:${P.height}px">${plate(P, { shadow: true, radius: 6 })}</div>
      <div style="position:absolute;left:0;right:0;bottom:${K.markBottom}px;text-align:center;font:italic 500 26px 'Playfair Display';${GOLD}">D. scribe</div>
    </div>
  </div>`;
  return page(K.width, K.height, body);
}

function coverHtml() {
  const V = L.cover;
  const body = `<div style="position:absolute;inset:0;background:radial-gradient(ellipse at 40% 25%,#245c5c,#163f40 70%)"></div>
    <div class="n16" style="position:absolute;inset:0"></div>
    <div style="position:absolute;inset:42px;border:3px solid #D9A84E;opacity:.85"></div>
    <div style="position:absolute;inset:56px;border:1.5px solid #D9A84E;opacity:.5"></div>
    ${centered(V.eyebrowTop, `font:700 20px Manrope;letter-spacing:.42em;${GOLD}`, "THE STORIES OF")}
    ${centered(V.subtitleTop, "font:400 36px 'Playfair Display';color:#E9DDBF", "A book waiting to be written")}
    ${centered(V.starsTop, `font:28px serif;${GOLD}`, "✦ ✦ ✦")}
    <div style="position:absolute;left:0;right:0;bottom:${V.markBottom}px;text-align:center;font:italic 500 36px 'Playfair Display';${GOLD}">D. scribe</div>`;
  return page(V.width, V.height, body);
}

function plateHtml() {
  const P = L.plate;
  return page(P.width, P.height, plate(P, { shadow: false, radius: 0 }), "#F6EEDC");
}

function shoot(name, html, w, h, scale) {
  const file = path.join(work, `${name}.html`);
  const png = path.join(work, `${name}.png`);
  fs.writeFileSync(file, html);
  execFileSync(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    `--window-size=${w},${h}`,
    `--force-device-scale-factor=${scale}`,
    "--virtual-time-budget=15000",
    `--screenshot=${png}`,
    pathToFileURL(file).href,
  ], { stdio: "ignore" });
  return png;
}

const jobs = [
  { name: "card-base", html: cardHtml(), w: L.card.width, h: L.card.height, scale: 1 },
  { name: "cover-base", html: coverHtml(), w: L.cover.width, h: L.cover.height, scale: 1 },
  { name: "plate-base", html: plateHtml(), w: L.plate.width, h: L.plate.height, scale: L.plate.printScale },
];
fs.mkdirSync(outDir, { recursive: true });
for (const j of jobs) {
  const png = shoot(j.name, j.html, j.w, j.h, j.scale);
  const meta = await sharp(png).metadata();
  const want = [j.w * j.scale, j.h * j.scale];
  if (meta.width !== want[0] || meta.height !== want[1]) throw new Error(`${j.name}: got ${meta.width}x${meta.height}, want ${want.join("x")}`);
  const out = path.join(outDir, `${j.name}.jpg`);
  await sharp(png).jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: "4:4:4" }).toFile(out);
  console.log(`${out} ${meta.width}x${meta.height} ${fs.statSync(out).size} bytes`);
}
