// Rasterizes the SVG logo into PWA / favicon PNG icons.
// Usage: node scripts/make-icons.mjs
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();
const svg = fs.readFileSync(path.join(root, "public/logo.svg"));
const outDir = path.join(root, "public/icons");
fs.mkdirSync(outDir, { recursive: true });

const targets = [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["icon-maskable-512.png", 512, 0.72],
  ["apple-touch-icon.png", 180, 0.82],
  ["favicon-32.png", 32],
  ["favicon-16.png", 16],
];

for (const [name, size, scale] of targets) {
  let img = sharp(svg, { density: 384 }).resize(size, size);
  if (scale) {
    img = sharp(svg, { density: 384 }).resize(Math.round(size * scale), Math.round(size * scale));
    const inner = await img.png().toBuffer();
    img = sharp({
      create: { width: size, height: size, channels: 4, background: "#06141A" },
    }).composite([{ input: inner, gravity: "centre" }]);
  }
  await img.png().toFile(path.join(outDir, name));
  console.log("wrote", name);
}

// 1024px app preview of the mark (handy for README / inspect)
await sharp(svg, { density: 512 })
  .resize(1024, 1024)
  .png()
  .toFile(path.join(root, "design/mockups/live-chess-logo.png"));
console.log("wrote design/mockups/live-chess-logo.png");
