// Uygulama simgelerini logodan üretir: node scripts/make-icons.mjs
// - public/icons/icon-192.png, icon-512.png  (köşeleri yuvarlak, "any")
// - public/icons/maskable-512.png            (Android'in kırptığı tam kare; logo güvenli alanda)
// - app/apple-icon.png                       (iPhone ana ekranı; köşeleri iOS yuvarlar)
// Logo: açık kitap + ses dalgası (components/Logo.tsx ile aynı çizim).
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const out = path.join(root, "public", "icons");
fs.mkdirSync(out, { recursive: true });

/** Logo işareti 64 birimlik koordinatta; scale ile ortalanır. */
const mark = (scale) => {
  const t = (32 * (1 - scale)).toFixed(2);
  return `
  <g transform="translate(${t} ${t}) scale(${scale})">
    <path d="M8 29q12-6.5 23 0v24q-11-6.5-23 0z" fill="#ff6b4a"/>
    <path d="M56 29q-12-6.5-23 0v24q11-6.5 23 0z" fill="#ffb35c"/>
    <rect x="22.5" y="13" width="5.2" height="10" rx="2.6" fill="#ffd27a"/>
    <rect x="29.4" y="7" width="5.2" height="16" rx="2.6" fill="#ffd27a"/>
    <rect x="36.3" y="13" width="5.2" height="10" rx="2.6" fill="#ffd27a"/>
  </g>`;
};

const svg = ({ rounded, scale }) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="${rounded ? 14 : 0}" fill="#151922"/>
  ${mark(scale)}
</svg>`;

const jobs = [
  { file: path.join(out, "icon-192.png"), size: 192, rounded: true, scale: 0.92 },
  { file: path.join(out, "icon-512.png"), size: 512, rounded: true, scale: 0.92 },
  // Maskable: Android simgeyi daire/yuvarlak kare kırpar; içerik merkezdeki %80'lik alanda kalmalı
  { file: path.join(out, "maskable-512.png"), size: 512, rounded: false, scale: 0.66 },
  { file: path.join(root, "app", "apple-icon.png"), size: 180, rounded: false, scale: 0.78 },
];

for (const j of jobs) {
  await sharp(Buffer.from(svg(j)), { density: 72 * (j.size / 64) * 2 })
    .resize(j.size, j.size)
    .png({ compressionLevel: 9 })
    .toFile(j.file);
  console.log("✓", path.relative(root, j.file), `${j.size}px`);
}
