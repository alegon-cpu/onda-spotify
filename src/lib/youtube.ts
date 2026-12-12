// Búsqueda con la YouTube Data API v3 (necesita una API key gratuita de Google Cloud).
import { settingsStore } from './store';
import type { Track } from './types';

const API = 'https://www.googleapis.com/youtube/v3';
const CACHE_KEY = 'onda.searchCache';
const CACHE_TTL = 7 * 24 * 3600 * 1000;

export const getApiKey = () => (import.meta.env.VITE_YOUTUBE_API_KEY || settingsStore.get().apiKey || '').trim();
export const apiKeyFromEnv = () => Boolean(import.meta.env.VITE_YOUTUBE_API_KEY);

export class YtError extends Error {}

async function call<T>(path: string, params: Record<string, string>): Promise<T> {
  const key = getApiKey();
  if (!key) throw new YtError('Falta la API key de YouTube (Ajustes).');
  const res = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, key })}`, { cache: 'no-store' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = json?.error?.errors?.[0]?.reason as string | undefined;
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded')
      throw new YtError('Se ha agotado el cupo diario de búsquedas de YouTube. Vuelve a probar mañana.');
    if (reason === 'keyInvalid' || res.status === 400) throw new YtError('La API key de YouTube no es válida.');
    if (res.status === 403) throw new YtError('YouTube ha rechazado la petición (revisa las restricciones de la API key).');
    throw new YtError(json?.error?.message ?? `Error ${res.status}`);
  }
  return json as T;
}

/** "PT3M25S" → 205000 */
export function parseIsoDuration(iso: string) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso ?? '');
  if (!m) return 0;
  return ((+(m[1] ?? 0) * 60 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 1000;
}

const decode = (s: string) => {
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
};

/** Saca artista y título de un vídeo musical ("Artista - Canción (Official Video)"). */
export function parseTitle(rawTitle: string, channel: string) {
  const clean = (s: string) =>
    s
      .replace(/\s*[([](?:official|oficial|video|v[íi]deo|audio|lyrics?|letra|visualizer|mv|hd|4k|remaster)[^)\]]*[)\]]/gi, '')
      .replace(/\s*\|\s*.*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  const title = decode(rawTitle);
  const ch = decode(channel).replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*Official$/i, '').trim();
  const dash = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) return { artist: dash[1].trim(), title: clean(dash[2]) || dash[2].trim() };
  return { artist: ch, title: clean(title) || title };
}

interface VideoItem {
  id: string;
  snippet: { title: string; channelTitle: string; thumbnails: Record<string, { url: string }> };
  contentDetails: { duration: string };
  status?: { embeddable: boolean };
}

async function videosById(ids: string[]): Promise<Track[]> {
  if (!ids.length) return [];
  const r = await call<{ items: VideoItem[] }>('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') });
  const byId = new Map(r.items.map((v) => [v.id, v]));
  return ids
    .map((id) => byId.get(id))
    .filter((v): v is VideoItem => !!v && v.status?.embeddable !== false)
    .map((v) => {
      const { artist, title } = parseTitle(v.snippet.title, v.snippet.channelTitle);
      const th = v.snippet.thumbnails;
      return {
        id: v.id,
        title,
        artist,
        thumb: (th.medium ?? th.high ?? th.default)?.url ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
        durationMs: parseIsoDuration(v.contentDetails.duration),
      };
    });
}

/** Si el texto es un enlace de YouTube / YouTube Music devuelve el id del vídeo. */
export function videoIdFromUrl(text: string): string | null {
  try {
    const u = new URL(text.trim());
    if (/(^|\.)youtu\.be$/.test(u.hostname)) return u.pathname.slice(1) || null;
    if (/youtube\.com$/.test(u.hostname)) return u.searchParams.get('v') ?? u.pathname.match(/\/(?:shorts|embed)\/([\w-]{11})/)?.[1] ?? null;
  } catch {
    /* no es una URL */
  }
  return null;
}

type Cache = Record<string, { at: number; tracks: Track[] }>;

/** Busca canciones. Cuesta ~101 unidades de cupo (de 10.000 diarias), por eso se guarda en caché. */
export async function searchTracks(q: string): Promise<Track[]> {
  const id = videoIdFromUrl(q);
  if (id) return videosById([id]);

  const norm = q.trim().toLowerCase();
  let cache: Cache = {};
  try {
    cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    /* vacío */
  }
  const hit = cache[norm];
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.tracks;

  const r = await call<{ items: { id: { videoId: string } }[] }>('search', {
    part: 'id',
    type: 'video',
    videoCategoryId: '10', // Música
    videoEmbeddable: 'true',
    maxResults: '25',
    q,
  });
  const tracks = await videosById(r.items.map((i) => i.id.videoId));

  cache[norm] = { at: Date.now(), tracks };
  const entries = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 150);
  localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  return tracks;
}
