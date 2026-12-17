// Canciones largas (podcasts, sesiones de DJ…): Onda recuerda por dónde ibas y sigue desde ahí.
import { settingsStore } from './store';

const KEY = 'onda.resume';
/** a partir de esta duración se recuerda la posición */
export const LONG_MS = 20 * 60_000;
const MAX = 60;

type Saved = Record<string, { ms: number; at: number }>;
function read(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

/** Guarda por dónde vas (solo en canciones largas, y no al principio ni al final). */
export function savePos(id: string, ms: number, durMs: number) {
  if (!id || durMs < LONG_MS || settingsStore.get().resumeLong === false) return;
  const all = read();
  if (ms < 60_000 || ms > durMs - 90_000) {
    if (!all[id]) return;
    delete all[id];
  } else {
    if (all[id] && Math.abs(all[id].ms - ms) < 5000) return;
    all[id] = { ms: Math.round(ms), at: Date.now() };
    const keys = Object.keys(all).sort((a, b) => all[a].at - all[b].at);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete all[k];
  }
  localStorage.setItem(KEY, JSON.stringify(all));
}

/** Dónde seguir esta canción (0 si desde el principio). */
export function resumeAt(id: string): number {
  if (!id || settingsStore.get().resumeLong === false) return 0;
  return read()[id]?.ms ?? 0;
}
