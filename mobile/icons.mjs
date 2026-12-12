// Pone el icono de Onda en la app de Android (a partir de public/pwa-512x512.png).
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../package.json', import.meta.url))('sharp');
import fs from 'node:fs';
const src = '../public/pwa-512x512.png';
const res = 'android/app/src/main/res';
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [d, s] of Object.entries(sizes)) {
  const dir = `${res}/mipmap-${d}`;
  await sharp(src).resize(s, s).toFile(`${dir}/ic_launcher.png`);
  const r = Buffer.from(`<svg width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}"/></svg>`);
  await sharp(src).resize(s, s).composite([{ input: r, blend: 'dest-in' }]).toFile(`${dir}/ic_launcher_round.png`);
}
fs.rmSync(`${res}/mipmap-anydpi-v26`, { recursive: true, force: true });
console.log('iconos listos');
