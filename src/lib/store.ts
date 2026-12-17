// Almacenamiento local (por dispositivo) con suscripción para React.
import { useSyncExternalStore } from 'react';
import { trackKey, type Play, type Playlist, type Settings, type Track } from './types';
import { createBigStore } from './bigStore';

type Listener = () => void;

export function createStore<T>(key: string, initial: T) {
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

export const settingsStore = createStore<Settings>('onda.settings', {
  lockScreenControls: true,
  apiKey: '',
  autoplay: true,
  accent: 'violeta',
  dynamicColor: true,
  visualizer: 'barras',
  reduceMotion: false,
  compact: false,
  greetingName: '',
  showExplicitHint: true,
  discord: true,
  showVideo: false,
  panelView: 'queue',
  dataSaver: 'auto',
  normalize: true,
  theme: 'dark',
  customAccent: '#a99bff',
});
export const updateSettings = (p: Partial<Settings>) => settingsStore.set((s) => ({ ...s, ...p }));
// El vídeo ya no se enseña nunca (solo gastaba): quien lo tuviera encendido pasa a la portada
if (settingsStore.get().showVideo) updateSettings({ showVideo: false });
// quien encendió «Vídeo en pantalla grande» (3.0.6) pasa a la opción equivalente
if (settingsStore.get().videoFull && !settingsStore.get().videoMode) updateSettings({ videoMode: 'grande', videoFull: false });

/** Artistas y álbumes guardados (del catálogo) */
export interface SavedArtist { id: number; name: string; image: string }
export interface SavedAlbum { id: number; title: string; artist: string; cover: string }
export const savedArtistsStore = createStore<SavedArtist[]>('onda.savedArtists', []);
export const savedAlbumsStore = createStore<SavedAlbum[]>('onda.savedAlbums', []);
export const toggleSaved = {
  artist(a: SavedArtist) {
    savedArtistsStore.set((l) => (l.some((x) => x.id === a.id) ? l.filter((x) => x.id !== a.id) : [a, ...l]));
  },
  album(a: SavedAlbum) {
    savedAlbumsStore.set((l) => (l.some((x) => x.id === a.id) ? l.filter((x) => x.id !== a.id) : [a, ...l]));
  },
};
export const favoritesStore = createStore<Track[]>('onda.favorites', []);
export const playlistsStore = createStore<Playlist[]>('onda.playlists', []);
// El historial va en IndexedDB (puede ser grande): ver bigStore.ts
export const playsStore = createBigStore<Play[]>('onda.plays', [], (stored, now) => {
  if (!now.length) return Array.isArray(stored) ? stored : [];
  const seen = new Set(stored.map((p) => `${p.id}@${p.ts}`));
  return [...stored, ...now.filter((p) => !seen.has(`${p.id}@${p.ts}`))].sort((a, b) => a.ts - b.ts);
});

const MAX_PLAYS = 20000;

export const library = {
  isFav: (t: Track) => favoritesStore.get().some((x) => trackKey(x) === trackKey(t)),
  toggleFav(t: Track) {
    const k = trackKey(t);
    favoritesStore.set((f) => (f.some((x) => trackKey(x) === k) ? f.filter((x) => trackKey(x) !== k) : [{ ...t, addedAt: Date.now() }, ...f]));
  },
  createPlaylist(name: string, first?: Track) {
    const p: Playlist = { id: crypto.randomUUID(), name, tracks: first ? [{ ...first, addedAt: Date.now() }] : [], createdAt: Date.now() };
    playlistsStore.set((ps) => [p, ...ps]);
    return p;
  },
  addToPlaylist(pid: string, t: Track) {
    playlistsStore.set((ps) =>
      ps.map((p) => (p.id === pid && !p.tracks.some((x) => trackKey(x) === trackKey(t)) ? { ...p, tracks: [...p.tracks, { ...t, addedAt: Date.now() }] } : p)),
    );
  },
  removeFromPlaylist(pid: string, key: string) {
    playlistsStore.set((ps) =>
      ps.map((p) => {
        if (p.id !== pid) return p;
        const gone = p.tracks.find((x) => trackKey(x) === key);
        // en una lista enlazada, lo que quitas no vuelve al actualizarla
        const link = p.link && gone?.src ? { ...p.link, hidden: [...new Set([...(p.link.hidden ?? []), gone.src])] } : p.link;
        return { ...p, link, tracks: p.tracks.filter((x) => trackKey(x) !== key) };
      }),
    );
  },
  unlinkPlaylist(pid: string) {
    playlistsStore.set((ps) => ps.map((p) => (p.id === pid ? { ...p, link: undefined } : p)));
  },
  renamePlaylist(pid: string, name: string) {
    playlistsStore.set((ps) => ps.map((p) => (p.id === pid ? { ...p, name } : p)));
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
      savedArtists: savedArtistsStore.get(),
      savedAlbums: savedAlbumsStore.get(),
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
  favoritesStore.set((f) => byKey(f, d.favorites ?? [], trackKey));
  savedArtistsStore.set((f) => byKey(f, d.savedArtists ?? [], (a) => String(a.id)));
  savedAlbumsStore.set((f) => byKey(f, d.savedAlbums ?? [], (a) => String(a.id)));
  playlistsStore.set((p) => byKey(p, d.playlists ?? [], (x) => x.id));
  playsStore.set((p) => byKey(p, d.plays ?? [], (x) => `${x.id}@${x.ts}`).sort((a, b) => a.ts - b.ts));
}

export function clearHistory() {
  playsStore.set([]);
  localStorage.removeItem('onda.home');
}
export function clearCaches() {
  ['onda.searchCache', 'onda.home', 'onda.artistIds'].forEach((k) => localStorage.removeItem(k));
  Object.keys(sessionStorage).filter((k) => k.startsWith('dz:')).forEach((k) => sessionStorage.removeItem(k));
}
