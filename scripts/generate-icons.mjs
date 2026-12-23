import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const outDir = path.resolve(process.cwd(), "public", "icons");
await fs.mkdir(outDir, { recursive: true });

function buildIconSvg(size) {
  const pad = Math.round(size * 0.08);
  const inner = size - pad * 2;
  const stroke = Math.max(4, Math.round(size * 0.035));
  const accentSize = Math.round(size * 0.22);
  const accentX = pad + Math.round(inner * 0.14);
  const accentY = pad + Math.round(inner * 0.14);
  const barX = pad + Math.round(inner * 0.14);
  const barW = Math.round(inner * 0.72);
  const barH = Math.max(6, Math.round(size * 0.07));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" fill="#F3F3EE"/>
    <rect x="${pad}" y="${pad}" width="${inner}" height="${inner}" fill="#FFFFFF" stroke="#0A0A0A" stroke-width="${stroke}"/>
    <rect x="${accentX}" y="${accentY}" width="${accentSize}" height="${accentSize}" fill="#FF3B00" stroke="#0A0A0A" stroke-width="${Math.max(3, Math.round(stroke * 0.75))}"/>
    <rect x="${barX}" y="${pad + Math.round(inner * 0.56)}" width="${barW}" height="${barH}" fill="#0A0A0A"/>
    <rect x="${barX}" y="${pad + Math.round(inner * 0.72)}" width="${Math.round(barW * 0.65)}" height="${barH}" fill="#0A0A0A"/>
  </svg>`;
}

for (const [name, size] of [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["apple-touch-icon.png", 180],
]) {
  const svg = buildIconSvg(size);
  await sharp(Buffer.from(svg)).png().toFile(path.join(outDir, name));
}
console.log("Generated PWA icons in public/icons/");
