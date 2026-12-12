// Genera los PNG de la PWA a partir de los SVG originales de /public.
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const out = [
  ['public/icon.svg', 'public/pwa-192x192.png', 192],
  ['public/icon.svg', 'public/pwa-512x512.png', 512],
  ['public/icon-maskable.svg', 'public/maskable-512x512.png', 512],
  ['public/icon-maskable.svg', 'public/apple-touch-icon.png', 180],
  ['public/icon.svg', 'public/favicon-64.png', 64],
];

for (const [src, dest, size] of out) {
  const svg = await readFile(src);
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(dest);
  console.log('✔', dest);
}
