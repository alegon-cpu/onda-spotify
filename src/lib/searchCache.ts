// Buscador más rápido:
// - Sugerencias al momento mientras escribes, sacadas de lo que ya tienes en el aparato
//   (búsquedas recientes, artistas guardados, favoritos, listas e historial). Sin internet.
// - Los resultados de las últimas búsquedas se guardan en el aparato: repetir una búsqueda (o
//   volver a Onda otro día) es instantáneo y no gasta datos.
import { createBigStore } from './bigStore';
import { favoritesStore, playlistsStore, playsStore, savedArtistsStore } from './store';
import type { Track } from './types';
import type { DzAlbum, DzArtist } from './deezer';

export interface SearchRes {
  tracks: Track[];
  artists: DzArtist[];
  albums: DzAlbum[];
}
type Saved = Record<string, { at: number; res: SearchRes }>;

const MAX = 40;
const TTL = 3 * 86_400_000;
const cache = createBigStore<Saved>('onda.searchRes', {}, (stored, cur) => ({ ...stored, ...cur }));

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export function cachedSearch(q: string): SearchRes | null {
  const hit = cache.get()[norm(q)];
  return hit && Date.now() - hit.at < TTL ? hit.res : null;
}

export function saveSearch(q: string, res: SearchRes) {
  const k = norm(q);
  if (!k) return;
  cache.set((all) => {
    const next: Saved = { ...all, [k]: { at: Date.now(), res } };
    const keys = Object.keys(next).sort((a, b) => next[a].at - next[b].at);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) delete next[old];
    return next;
  });
}

export interface Suggestion {
  kind: 'recent' | 'artist' | 'track';
  label: string;
  sub?: string;
  img?: string;
  artistId?: number;
  track?: Track;
}

/** Hasta `max` sugerencias de lo que hay en el aparato (sin internet). */
export function localSuggestions(q: string, recent: string[], max = 6): Suggestion[] {
  const n = norm(q);
  if (!n) return [];
  const has = (s: string) => norm(s).includes(n);
  const starts = (s: string) => norm(s).startsWith(n);
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  const push = (s: Suggestion, key: string) => {
    if (seen.has(key) || out.length >= max) return;
    seen.add(key);
    out.push(s);
  };
  for (const r of recent) if (starts(r) && norm(r) !== n) push({ kind: 'recent', label: r }, 'r:' + norm(r));
  for (const a of savedArtistsStore.get()) if (has(a.name)) push({ kind: 'artist', label: a.name, sub: 'Artista guardado', img: a.image, artistId: a.id }, 'a:' + a.id);
  const tracks: Track[] = [...favoritesStore.get(), ...playlistsStore.get().flatMap((p) => p.tracks)];
  for (const t of tracks) if (has(t.title) || has(t.artist)) push({ kind: 'track', label: t.title, sub: t.artist, img: t.cover || t.thumb, track: t }, 't:' + norm(t.artist + '|' + t.title));
  // historial: lo más reciente primero
  const plays = playsStore.get();
  for (let i = plays.length - 1; i >= 0 && out.length < max; i--) {
    const p = plays[i];
    if (has(p.title) || has(p.artist))
      push({ kind: 'track', label: p.title, sub: p.artist, img: p.cover || p.thumb, track: { id: p.id, title: p.title, artist: p.artist, thumb: p.thumb, cover: p.cover, durationMs: 0, artistId: p.artistId } }, 't:' + norm(p.artist + '|' + p.title));
  }
  return out;
}
