// Color dominante de una portada (las imágenes de YouTube y Deezer permiten CORS).
const cache = new Map<string, string>();

export function hashHue(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export async function dominantColor(url: string | undefined, fallbackSeed = ''): Promise<string> {
  const fb = `hsl(${hashHue(fallbackSeed || url || 'onda')} 55% 38%)`;
  if (!url) return fb;
  if (cache.has(url)) return cache.get(url)!;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    // Media ponderada por saturación: evita grises y negros
    let r = 0, gg = 0, b = 0, wsum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      const max = Math.max(R, G, B), min = Math.min(R, G, B);
      const sat = max ? (max - min) / max : 0;
      const light = max / 255;
      const w = 0.05 + sat * sat * (light > 0.15 && light < 0.95 ? 1 : 0.2);
      r += R * w; gg += G * w; b += B * w; wsum += w;
    }
    r /= wsum; gg /= wsum; b /= wsum;
    // Oscurece un poco para que el texto blanco se lea bien
    const k = Math.min(1, 150 / Math.max(r, gg, b, 1));
    const col = `rgb(${Math.round(r * k)} ${Math.round(gg * k)} ${Math.round(b * k)})`;
    cache.set(url, col);
    return col;
  } catch {
    return fb;
  }
}
