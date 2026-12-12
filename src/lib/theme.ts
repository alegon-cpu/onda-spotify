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
export const accentOf = (id: Accent) => ACCENTS.find((x) => x.id === id) ?? ACCENTS[0];
