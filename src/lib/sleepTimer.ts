// Temporizador para dormir: para la música pasados unos minutos o al acabar la canción que suena.
// Un solo setTimeout (nada de comprobar cada segundo): no gasta batería mientras espera.
import { useSyncExternalStore } from 'react';

export type Sleep = { kind: 'off' } | { kind: 'at'; at: number } | { kind: 'track' };

let state: Sleep = { kind: 'off' };
let timer = 0;
let pauseFn: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (s: Sleep) => {
  state = s;
  listeners.forEach((l) => l());
};

/** El reproductor dice cómo pausar (una vez). */
export function registerSleepPause(fn: () => void) {
  pauseFn = fn;
}

export function setSleep(minutes: number | 'track' | 'off') {
  clearTimeout(timer);
  if (minutes === 'off') return set({ kind: 'off' });
  if (minutes === 'track') return set({ kind: 'track' });
  const at = Date.now() + minutes * 60_000;
  timer = window.setTimeout(() => {
    pauseFn?.();
    set({ kind: 'off' });
  }, minutes * 60_000);
  set({ kind: 'at', at });
}

/** Al acabar una canción: si toca parar, lo apaga y devuelve true. */
export function sleepAtTrackEnd() {
  if (state.kind !== 'track') return false;
  set({ kind: 'off' });
  return true;
}

const sub = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useSleep = () => useSyncExternalStore(sub, () => state);
