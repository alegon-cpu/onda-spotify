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

// ---------------- Canciones del catálogo → vídeo de YouTube ----------------

// v4: se vuelven a buscar todas (antes una canción podía quedarse con otra del mismo canal)
const RESOLVED_KEY = 'onda.resolved4';
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const BAD = ['live', 'en vivo', 'directo', 'cover', 'karaoke', 'remix', '8d', 'sped up', 'slowed', 'reverb', 'instrumental', 'tutorial', 'reaction', 'nightcore', 'piano', 'acoustic', 'mashup', 'extended', ' loop', ' but ', ' edit '];

/** Título sin "(feat. …)", "[Remastered]" ni " - From …", para compararlo con el del vídeo. */
const coreTitle = (s: string) => norm(s.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '')) || norm(s);

/** ¿El vídeo es esta canción? (están casi todas las palabras del título) */
function sameSong(want: string, title: string) {
  if (!want) return true;
  if (title.includes(want)) return true;
  const words = want.split(' ').filter((w) => w.length > 1);
  if (!words.length) return false;
  const have = new Set(title.split(' '));
  return words.filter((w) => have.has(w)).length / words.length >= 0.75;
}

function resolvedMap(): Record<string, string | string[]> {
  try {
    return JSON.parse(localStorage.getItem(RESOLVED_KEY) || '{}');
  } catch {
    return {};
  }
}
const asList = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/** Devuelve el id de vídeo ya conocido (sin gastar cupo) o '' */
export function knownVideo(t: Track) {
  const found = asList(resolvedMap()[trackKeyFor(t)])[0];
  // Canción del catálogo: vale lo que se buscó (el audio), no un vídeo guardado antes
  if (t.dz) return found || '';
  return t.id || found || '';
}
const trackKeyFor = (t: Track) => (t.dz ? `dz:${t.dz}` : `q:${norm(t.artist)}|${norm(t.title)}`);

/**
 * El vídeo elegido no se deja insertar: lo descarta y devuelve el siguiente candidato
 * de la misma búsqueda (sin gastar cupo), o '' si no quedan.
 */
export function nextCandidate(t: Track, badId: string) {
  const map = resolvedMap();
  const k = trackKeyFor(t);
  const list = asList(map[k]).filter((x) => x !== badId);
  map[k] = list;
  localStorage.setItem(RESOLVED_KEY, JSON.stringify(map));
  return list[0] || '';
}

interface Candidate {
  id: string;
  title: string;
  channel: string;
  /** null = no se sabe; -1 = no se deja insertar */
  durationMs: number | null;
}

/** Ordena los vídeos encontrados según lo que se parecen a la canción buscada. */
function rank(t: Track, items: Candidate[]) {
  const wantT = coreTitle(t.title);
  const wantA = norm(t.artist);
  const origHasBad = BAD.filter((b) => ` ${norm(t.title)} `.includes(b));
  return items
    .map((it, i) => {
      const title = norm(decode(it.title));
      const ch = norm(decode(it.channel));
      let score = 10 - i; // el orden de YouTube cuenta
      // Otra canción (aunque sea del mismo artista o de su canal oficial): nunca
      if (!sameSong(wantT, title)) return null;
      // Canal "Artista - Topic": la canción tal cual, sin intros ni escenas del videoclip
      if (/ topic$/.test(ch)) score += 12;
      if (ch && (ch.includes(wantA) || wantA.includes(ch.replace(/ ?vevo$/, '')))) score += 4;
      if (title.includes(wantT)) score += 5;
      if (title.includes(wantA)) score += 2;
      if (/\baudio\b/.test(title)) score += 6;
      else if (/lyric|letra/.test(title)) score += 3;
      // Videoclips: suelen llevar intros, escenas o finales distintos
      if (/official (music )?video|music video|video ?clip|video oficial|videoclip oficial|\bmv\b|\bm\/v\b|official visualizer|short film|cortometraje/.test(title)) score -= 7;
      for (const b of BAD) if (` ${title} `.includes(b) && !origHasBad.includes(b)) score -= 6;
      const d = it.durationMs;
      if (d === -1) score -= 20;
      else if (d != null && d > 0) {
        if (t.durationMs) {
          const diff = Math.abs(d - t.durationMs);
          if (diff < 2500) score += 8;
          else if (diff < 6000) score += 4;
          else if (diff < 15000) score -= 2; // seguramente con intro o final de vídeo
          else if (diff > 60000) return null; // recopilatorios, bucles de 1 hora, versiones extendidas: nunca
          else if (diff > 45000) score -= 12;
        } else if (d > 15 * 60 * 1000) return null; // recopilatorios de una hora
      }
      return { id: it.id, score };
    })
    .filter((x): x is { id: string; score: number } => x != null)
    .sort((a, b) => b.score - a.score)
    .filter((x) => x.score > -2)
    .map((x) => x.id);
}

/** Búsqueda rápida y sin cupo, con la función /api/yt de Onda. */
async function quickSearch(q: string): Promise<Candidate[]> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(`/api/yt?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
    if (!r.ok) return [];
    const j = (await r.json()) as { items?: Candidate[] };
    return j.items ?? [];
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

/** Con la API oficial de YouTube (gasta ~100 unidades del cupo diario). Solo si falla la rápida. */
async function officialSearch(t: Track): Promise<Candidate[]> {
  const r = await call<{ items: { id: { videoId: string }; snippet: { title: string; channelTitle: string } }[] }>('search', {
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    maxResults: '10',
    q: `${t.artist} ${t.title}`,
  });
  const items: Candidate[] = r.items.map((it) => ({ id: it.id.videoId, title: it.snippet.title, channel: it.snippet.channelTitle, durationMs: null }));
  if (t.durationMs) {
    try {
      const info = new Map((await videosById(items.map((x) => x.id))).map((v) => [v.id, v.durationMs]));
      for (const x of items) x.durationMs = info.get(x.id) ?? -1;
    } catch {
      /* sin comprobación */
    }
  }
  return items;
}

/** Encuentra el mejor vídeo de YouTube para una canción del catálogo. */
export async function resolveTrack(t: Track): Promise<Track> {
  const known = knownVideo(t);
  if (known) return { ...t, id: known, thumb: t.thumb || `https://i.ytimg.com/vi/${known}/mqdefault.jpg` };

  // "audio" hace que YouTube saque primero la canción (Topic / audio oficial) que el videoclip
  const [a, b] = await Promise.all([quickSearch(`${t.artist} ${t.title} audio`), quickSearch(`${t.artist} ${t.title}`)]);
  const seen = new Set<string>();
  let ids = rank(t, [...a, ...b].filter((x) => !seen.has(x.id) && seen.add(x.id)));
  if (!ids.length) ids = rank(t, await officialSearch(t));
  if (!ids.length) throw new YtError(`No encuentro "${t.title}" en YouTube.`);
  const map = resolvedMap();
  map[trackKeyFor(t)] = ids;
  localStorage.setItem(RESOLVED_KEY, JSON.stringify(map));
  return { ...t, id: ids[0], thumb: t.thumb || `https://i.ytimg.com/vi/${ids[0]}/mqdefault.jpg` };
}

// ---------------- Listas de YouTube / YouTube Music ----------------

/** Id de una lista de YouTube o YouTube Music ("list=PL…", "browse/VLPL…") o null. */
export function playlistIdFromUrl(text: string): string | null {
  try {
    const u = new URL(text.trim());
    if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) return null;
    const list = u.searchParams.get('list') ?? u.pathname.match(/\/browse\/VL([\w-]+)/)?.[1];
    return list || null;
  } catch {
    return null;
  }
}

/** Lee una lista pública (1 unidad de cupo por cada 50 canciones, más 1 por cada 50 para la duración). */
export async function youtubePlaylist(listId: string, onProgress?: (n: number) => void): Promise<{ name: string; tracks: Track[] }> {
  if (listId === 'LM' || listId === 'LL' || listId === 'WL')
    throw new YtError('Tus "Me gusta" y "Ver más tarde" son privados: crea una lista pública o no listada con esas canciones y pega su enlace.');
  const info = await call<{ items: { snippet: { title: string } }[] }>('playlists', { part: 'snippet', id: listId });
  if (!info.items?.length) throw new YtError('No encuentro esa lista. Comprueba que sea pública o no listada.');
  const ids: string[] = [];
  let pageToken = '';
  do {
    const r = await call<{ nextPageToken?: string; items: { contentDetails: { videoId: string } }[] }>('playlistItems', {
      part: 'contentDetails',
      playlistId: listId,
      maxResults: '50',
      ...(pageToken ? { pageToken } : {}),
    });
    ids.push(...r.items.map((i) => i.contentDetails.videoId));
    pageToken = r.nextPageToken ?? '';
  } while (pageToken && ids.length < 1000);
  const tracks: Track[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    tracks.push(...(await videosById(ids.slice(i, i + 50))));
    onProgress?.(tracks.length);
  }
  return { name: info.items[0].snippet.title.replace(/^Album - /, ''), tracks };
}

/** Busca el vídeo por adelantado (al pasar el ratón por una canción), para que empiece al momento. */
let warmTimer = 0;
export function warmTrack(t: Track) {
  window.clearTimeout(warmTimer);
  if (knownVideo(t)) return;
  warmTimer = window.setTimeout(() => void resolveTrack(t).catch(() => {}), 250);
}
export const coolTrack = () => window.clearTimeout(warmTimer);
