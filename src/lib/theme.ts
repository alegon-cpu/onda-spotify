import type { Accent } from './types';

/** Colores de la app: tonos suaves de atardecer y noche. */
export const ACCENTS: { id: Accent; name: string; a: string; b: string }[] = [
  { id: 'violeta', name: 'Lavanda', a: '#a99bff', b: '#ffb59e' },
  { id: 'oceano', name: 'Océano', a: '#7cc4ff', b: '#8ef0c9' },
  { id: 'atardecer', name: 'Atardecer', a: '#ff9e7a', b: '#f7a1c4' },
  { id: 'bosque', name: 'Bosque', a: '#8fdca0', b: '#d6f08a' },
  { id: 'rosa', name: 'Rosa', a: '#f7a1c4', b: '#c3b1ff' },
  { id: 'oro', name: 'Oro', a: '#ffcf7a', b: '#ffe3a8' },
];
export const accentOf = (id: Accent, custom?: string) => {
  if (id === 'propio' && custom && /^#[0-9a-f]{6}$/i.test(custom)) return { id, name: 'Tu color', a: custom, b: shift(custom) };
  return ACCENTS.find((x) => x.id === id) ?? ACCENTS[0];
};

/** Segundo color del degradado: el mismo tono girado un poco y algo más claro. */
function shift(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360 + 35) % 360;
  const l2 = Math.min(0.85, l + 0.1);
  const c = (1 - Math.abs(2 * l2 - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l2 - c / 2;
  [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
