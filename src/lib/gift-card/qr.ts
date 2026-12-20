// QR code for the gift card: the giftee scans it and lands on /redeem with the
// code already filled in. Drawn as one SVG path (no quiet zone: the card's white
// tile is the quiet zone), handed to the renderer as a data URI.

import QRCode from "qrcode";

export function qrSvg(text: string, dark = "#2C2419"): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="${dark}" d="${d}"/></svg>`;
}

export function qrDataUri(text: string, dark?: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(qrSvg(text, dark)).toString("base64")}`;
}
