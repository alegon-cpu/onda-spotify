// Catálogo musical gratuito (API pública de Deezer, sin clave) para buscar y descubrir.
// La API no permite CORS, así que se usa JSONP. La música se reproduce siempre desde YouTube.
import type { Track } from './types';
import { cacheGet, cachePut } from './dzCache';

export interface DzArtist { id: number; name: string; picture_medium: string; picture_big: string; picture_xl?: string; nb_fan?: number; nb_album?: number }
export interface DzAlbum { id: number; title: string; cover_medium: string; cover_big: string; cover_xl?: string; artist?: DzArtist; release_date?: string; record_type?: string; tracks?: { data: DzTrack[] } }
export interface DzTrack {
  id: number;
  title: string;
  title_short?: string;
  duration: number;
  bpm?: number;
  artist: DzArtist;
  album: DzAlbum;
}
export interface DzPlaylist { id: number; title: string; picture_medium: string; picture_big: string; nb_tracks?: number }

const BASE = 'https://api.deezer.com';
const TTL = 12 * 3600 * 1000;
const mem = new Map<string, { at: number; data: unknown }>();
let seq = 0;
let active = 0;
const waiting: (() => void)[] = [];

async function slot() {
  if (active < 4) {
    active++;
    return;
  }
  await new Promise<void>((r) => waiting.push(r));
  active++;
}
function release() {
  active--;
  waiting.shift()?.();
}

function jsonp<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const cb = `__dz${Date.now().toString(36)}${seq++}`;
    const s = document.createElement('script');
    const timer = window.setTimeout(() => done(new Error('El catálogo no responde')), 12000);
    function done(err: Error | null, data?: T) {
      window.clearTimeout(timer);
      delete (window as unknown as Record<string, unknown>)[cb];
      s.remove();
      if (err) reject(err);
      else resolve(data as T);
    }
    (window as unknown as Record<string, unknown>)[cb] = (data: T & { error?: { message: string } }) =>
      data?.error ? done(new Error(data.error.message)) : done(null, data);
    s.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
    s.onerror = () => done(new Error('Sin conexión con el catálogo'));
    document.head.appendChild(s);
  });
}

export async function dz<T>(path: string, ttl = TTL): Promise<T> {
  const key = path;
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data as T;
  try {
    const raw = sessionStorage.getItem('dz:' + key);
    if (raw) {
      const v = JSON.parse(raw);
      if (Date.now() - v.at < ttl) {
        mem.set(key, v);
        return v.data as T;
      }
    }
  } catch {
    /* nada */
  }
  // fichas de artistas, álbumes y canciones: guardadas en el aparato entre sesiones
  const kept = await cacheGet<T>(key);
  if (kept !== undefined) {
    mem.set(key, { at: Date.now(), data: kept });
    return kept;
  }
  await slot();
  try {
    let data: T;
    try {
      data = await jsonp<T>(BASE + path);
    } catch (e) {
      // Límite de 50 peticiones / 5 s: reintento una vez
      if (/quota/i.test((e as Error).message)) {
        await new Promise((r) => setTimeout(r, 1500));
        data = await jsonp<T>(BASE + path);
      } else throw e;
    }
    const v = { at: Date.now(), data };
    mem.set(key, v);
    void cachePut(key, data);
    try {
      sessionStorage.setItem('dz:' + key, JSON.stringify(v));
    } catch {
      /* lleno */
    }
    return data;
  } finally {
    release();
  }
}

type List<T> = { data: T[] };

export const catalog = {
  searchTracks: (q: string, limit = 25) => dz<List<DzTrack>>(`/search/track?limit=${limit}&q=${encodeURIComponent(q)}`).then((r) => r.data ?? []),
  searchArtists: (q: string, limit = 10) => dz<List<DzArtist>>(`/search/artist?limit=${limit}&q=${encodeURIComponent(q)}`).then((r) => r.data ?? []),
  searchAlbums: (q: string, limit = 12) => dz<List<DzAlbum>>(`/search/album?limit=${limit}&q=${encodeURIComponent(q)}`).then((r) => r.data ?? []),
  artist: (id: number) => dz<DzArtist>(`/artist/${id}`),
  artistTop: (id: number, limit = 10) => dz<List<DzTrack>>(`/artist/${id}/top?limit=${limit}`).then((r) => r.data ?? []),
  related: (id: number, limit = 12) => dz<List<DzArtist>>(`/artist/${id}/related?limit=${limit}`).then((r) => r.data ?? []),
  artistAlbums: (id: number) => dz<List<DzAlbum>>(`/artist/${id}/albums?limit=30`).then((r) => r.data ?? []),
  album: (id: number) => dz<DzAlbum>(`/album/${id}`),
  track: (id: number) => dz<DzTrack>(`/track/${id}`, 7 * 24 * 3600 * 1000),
  chartTracks: () => dz<List<DzTrack>>('/chart/0/tracks?limit=30').then((r) => r.data ?? []),
  chartArtists: () => dz<List<DzArtist>>('/chart/0/artists?limit=20').then((r) => r.data ?? []),
  chartAlbums: () => dz<List<DzAlbum>>('/chart/0/albums?limit=20').then((r) => r.data ?? []),
  chartPlaylists: () => dz<List<DzPlaylist>>('/chart/0/playlists?limit=12').then((r) => r.data ?? []),
  playlist: (id: number) => dz<DzPlaylist & { tracks: List<DzTrack> }>(`/playlist/${id}`),
  playlistTracks: (id: number, index: number) => dz<List<DzTrack>>(`/playlist/${id}/tracks?index=${index}&limit=100`).then((r) => r.data ?? []),
};

/** Busca el id de Deezer de un artista por su nombre (para historial antiguo de YouTube). */
export async function findArtistId(name: string): Promise<number | undefined> {
  const k = 'onda.artistIds';
  const map: Record<string, number> = JSON.parse(localStorage.getItem(k) || '{}');
  const key = name.toLowerCase().trim();
  if (map[key]) return map[key];
  const [a] = await catalog.searchArtists(name, 1).catch(() => []);
  if (!a) return undefined;
  map[key] = a.id;
  try {
    localStorage.setItem(k, JSON.stringify(map));
  } catch {
    /* lleno */
  }
  return a.id;
}

export function fromDz(t: DzTrack, album?: DzAlbum): Track {
  const al = t.album ?? album;
  return {
    id: '',
    dz: t.id,
    title: t.title_short || t.title,
    artist: t.artist?.name ?? album?.artist?.name ?? '',
    artistId: t.artist?.id ?? album?.artist?.id,
    album: al?.title,
    albumId: al?.id,
    cover: al?.cover_big || al?.cover_medium || album?.cover_big,
    thumb: al?.cover_medium || album?.cover_medium || '',
    durationMs: (t.duration ?? 0) * 1000,
    bpm: t.bpm || undefined,
  };
}

export const bigPicture = (a: DzArtist) => a.picture_xl || a.picture_big || a.picture_medium;
