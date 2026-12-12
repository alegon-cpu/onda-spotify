// Almacenamiento local (por dispositivo) con suscripción para React.
import { useSyncExternalStore } from 'react';
import type { Play, Playlist, Settings, Track } from './types';

type Listener = () => void;

function createStore<T>(key: string, initial: T) {
  let value: T = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      value = Array.isArray(initial) ? (Array.isArray(parsed) ? parsed : initial) : { ...initial, ...parsed };
    }
  } catch {
    /* datos corruptos: se ignoran */
  }
  const listeners = new Set<Listener>();
  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (p: T) => T)(value) : next;
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* almacenamiento lleno */
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

type Store<T> = ReturnType<typeof createStore<T>>;
export function useStore<T>(s: Store<T>): T {
  return useSyncExternalStore(s.subscribe, s.get);
}

export const settingsStore = createStore<Settings>('onda.settings', { lockScreenControls: true, apiKey: '' });
export const favoritesStore = createStore<Track[]>('onda.favorites', []);
export const playlistsStore = createStore<Playlist[]>('onda.playlists', []);
export const playsStore = createStore<Play[]>('onda.plays', []);

const MAX_PLAYS = 20000;

export const library = {
  isFav: (id: string) => favoritesStore.get().some((t) => t.id === id),
  toggleFav(t: Track) {
    favoritesStore.set((f) => (f.some((x) => x.id === t.id) ? f.filter((x) => x.id !== t.id) : [t, ...f]));
  },
  createPlaylist(name: string, first?: Track) {
    const p: Playlist = { id: crypto.randomUUID(), name, tracks: first ? [first] : [], createdAt: Date.now() };
    playlistsStore.set((ps) => [p, ...ps]);
    return p;
  },
  addToPlaylist(pid: string, t: Track) {
    playlistsStore.set((ps) =>
      ps.map((p) => (p.id === pid && !p.tracks.some((x) => x.id === t.id) ? { ...p, tracks: [...p.tracks, t] } : p)),
    );
  },
  removeFromPlaylist(pid: string, id: string) {
    playlistsStore.set((ps) => ps.map((p) => (p.id === pid ? { ...p, tracks: p.tracks.filter((x) => x.id !== id) } : p)));
  },
  deletePlaylist(pid: string) {
    playlistsStore.set((ps) => ps.filter((p) => p.id !== pid));
  },
  addPlay(p: Play) {
    playsStore.set((all) => [...all, p].slice(-MAX_PLAYS));
  },
  updatePlayMs(ts: number, id: string, ms: number) {
    playsStore.set((all) => {
      const i = all.findLastIndex((p) => p.ts === ts && p.id === id);
      if (i < 0) return all;
      const copy = all.slice();
      copy[i] = { ...copy[i], ms };
      return copy;
    });
  },
};

/** Copia de seguridad: todo lo guardado en este dispositivo. */
export function exportData() {
  return JSON.stringify(
    {
      app: 'onda',
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites: favoritesStore.get(),
      playlists: playlistsStore.get(),
      plays: playsStore.get(),
    },
    null,
    1,
  );
}

export function importData(json: string) {
  const d = JSON.parse(json);
  if (d?.app !== 'onda') throw new Error('Este archivo no es una copia de Onda.');
  const byKey = <T,>(a: T[], b: T[], key: (x: T) => string) => {
    const m = new Map<string, T>();
    [...a, ...b].forEach((x) => m.set(key(x), x));
    return [...m.values()];
  };
  favoritesStore.set((f) => byKey(f, d.favorites ?? [], (t) => t.id));
  playlistsStore.set((p) => byKey(p, d.playlists ?? [], (x) => x.id));
  playsStore.set((p) => byKey(p, d.plays ?? [], (x) => `${x.id}@${x.ts}`).sort((a, b) => a.ts - b.ts));
}
