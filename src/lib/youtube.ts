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

export const decode = (s: string) => {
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
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* lleno */
  }
  return tracks;
}

// ---------------- Canciones del catálogo → vídeo de YouTube ----------------

// v5: se vuelven a buscar todas (antes ganaban a veces versiones de fans, doblajes o covers)
const RESOLVED_KEY = 'onda.resolved6';
/** Vídeos elegidos a mano con "Cambiar versión": mandan siempre y no se borran al cambiar la búsqueda. */
const PIN_KEY = 'onda.pinned';
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const BAD = [
  'live', 'en vivo', 'directo', 'cover', 'karaoke', 'remix', '8d', 'sped up', 'slowed', 'reverb', 'instrumental',
  'tutorial', ' sing ', ' sings ', 'reaction', 'reaccion', 'nightcore', 'piano', 'acoustic', 'mashup', 'extended', ' loop', ' but ', ' edit ',
  // versiones de fans, doblajes y comparativas (p. ej. "Ringleader" en francés dura lo mismo que la original)
  'fan song', 'fansong', 'fanmade', 'fan made', 'fandom', 'fandub', ' dub ', 'dubbed', 'doblaje', 'parody', 'parodia',
  'animatic', 'comparison', 'comparacion', 'split audio', ' vs ', 'version', 'versao', ' ai ', 'lofi', 'lo fi', 'bass boosted',
  'french', 'francais', 'japanese', 'espanol', 'spanish', 'castellano', 'latino', 'italiano', 'deutsch', 'german',
  'portugues', 'russian', 'polish', 'korean', 'chinese', 'traduccion', 'traducida', 'sub espanol', 'multilanguage',
  'brasil', 'brazil', 'dublado', 'doblado', 'doblada', 'latam', 'mexico', 'espana', 'france', 'italia', 'japan', 'deutschland',
];

/** Título sin "(feat. …)", "[Remastered]" ni " - From …", para compararlo con el del vídeo. */
const coreTitle = (s: string) =>
  norm(
    s
      .replace(/\s*[([【].*?[)\]】]/g, '')
      .replace(/\s+-\s+.*$/, '')
      // subtítulos largos tras " * ", "＊" o " ~ " (p. ej. "I'm Your Treasure Box * You have found…"):
      // los vídeos suelen llevar otro subtítulo, a veces en japonés
      .replace(/\s+[*＊~〜]\s+.*$/, '')
      .replace(/\s*＊.*$/, ''),
  ) || norm(s);

/** Palabras "malas" como palabra entera o inicio de palabra: "live" no debe pillar "hololive" ni "olive". */
const BAD_RE = new Map(
  BAD.map((b) => {
    const w = b.trim(); // solo letras, números y espacios: no hace falta escapar nada
    return [b, new RegExp(`(^|\\s)${w}${b.endsWith(' ') ? '(\\s|$)' : ''}`)];
  }),
);
const hasBad = (text: string, b: string) => BAD_RE.get(b)!.test(text);

/** ¿El vídeo es esta canción? (están casi todas las palabras del título) */
function sameSong(want: string, title: string) {
  if (!want) return true;
  if (title.includes(want)) return true;
  const words = want.split(' ').filter((w) => w.length > 1);
  if (!words.length) return false;
  const have = new Set(title.split(' '));
  return words.filter((w) => have.has(w)).length / words.length >= 0.75;
}

/*
 * Cachés guardadas en el aparato. Se leen de localStorage una sola vez y se quedan en memoria:
 * antes se volvían a leer enteras en cada comprobación (cientos de veces al cambiar de canción
 * con una lista larga). La de vídeos encontrados tiene tope para no llenar el almacenamiento.
 */
const MAX_RESOLVED = 4000;
const MAX_IDS = 6; // candidatos que se guardan por canción (por si el primero no se deja poner)
// búsquedas de versiones anteriores de Onda: ya no se usan y ocupaban sitio
for (const old of ['onda.resolved', 'onda.resolved2', 'onda.resolved3', 'onda.resolved4', 'onda.resolved5']) localStorage.removeItem(old);

function load<T>(key: string, empty: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? empty;
  } catch {
    return empty;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // almacenamiento lleno: se sigue funcionando con lo que hay en memoria
  }
}

let resolvedMem: Record<string, string | string[]> | null = null;
function resolvedMap(): Record<string, string | string[]> {
  return (resolvedMem ??= load<Record<string, string | string[]>>(RESOLVED_KEY, {}));
}
/** Guarda los vídeos de una canción (la pone la última: las más antiguas se borran primero). */
function setResolved(k: string, ids: string[]) {
  const m = resolvedMap();
  delete m[k];
  m[k] = ids.slice(0, MAX_IDS);
  const keys = Object.keys(m);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_RESOLVED))) delete m[old];
  if (!save(RESOLVED_KEY, m)) {
    // lleno: se queda con la mitad más reciente e intenta otra vez
    for (const old of Object.keys(m).slice(0, Math.floor(keys.length / 2))) delete m[old];
    save(RESOLVED_KEY, m);
  }
}
const asList = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/** Devuelve el id de vídeo ya conocido (sin gastar cupo) o '' */
export function knownVideo(t: Track) {
  const pin = pinnedVideo(t);
  if (pin) return pin;
  const found = asList(resolvedMap()[trackKeyFor(t)])[0];
  // Canción del catálogo: vale lo que se buscó (el audio), no un vídeo guardado antes
  if (t.dz) return found || '';
  return t.id || found || '';
}

let pinMem: Record<string, string> | null = null;
const pinMap = () => (pinMem ??= load<Record<string, string>>(PIN_KEY, {}));
/** Si el vídeo elegido a mano para esta canción es este, se olvida. */
export function unpin(t: Track, id: string) {
  const m = pinMap();
  if (m[trackKeyFor(t)] !== id) return;
  m[trackKeyFor(t)] = ''; // vacío (y no borrado) para que tus otros aparatos también lo olviden
  pinChanged();
  community?.vote(trackKeyFor(t), '');
}
const pinListeners = new Set<() => void>();
function pinChanged() {
  save(PIN_KEY, pinMap());
  pinListeners.forEach((l) => l());
}
/** Vídeos elegidos a mano, para sincronizarlos con tu cuenta. */
export const pinsStore = {
  get: () => ({ ...pinMap() }),
  set: (v: Record<string, string>) => {
    pinMem = { ...v };
    pinChanged();
  },
  subscribe: (l: () => void) => {
    pinListeners.add(l);
    return () => void pinListeners.delete(l);
  },
};
/** Vídeos que no se dejan poner fuera de YouTube (para no ofrecerlos otra vez). */
const BLOCKED_KEY = 'onda.noembed';
let blockedMem: string[] | null = null;
const blocked = () => (blockedMem ??= load<string[]>(BLOCKED_KEY, []));
export function markBlocked(id: string) {
  const b = blocked();
  if (b.includes(id)) return;
  b.push(id);
  if (b.length > 500) b.splice(0, b.length - 500);
  save(BLOCKED_KEY, b);
}
/** Vídeo elegido a mano para esta canción, o ''. */
export const pinnedVideo = (t: Track) => pinMap()[trackKeyFor(t)] || '';
/** Guarda el vídeo elegido a mano (sustituye al de la búsqueda para siempre en este aparato). */
export function pinVideo(t: Track, id: string) {
  pinMap()[trackKeyFor(t)] = id;
  pinChanged();
  community?.vote(trackKeyFor(t), id);
}

/*
 * Elecciones de todos: cuando alguien con cuenta elige una versión, cuenta como un voto para esa
 * canción. Al buscar una canción nueva, la versión más votada va primero (si no se te ha bloqueado).
 */
export interface Community {
  get(key: string): Promise<Record<string, string> | null>;
  vote(key: string, id: string): void;
}
let community: Community | null = null;
export const setCommunity = (c: Community | null) => void (community = c);
async function communityPick(t: Track): Promise<string> {
  if (!community) return '';
  try {
    const votes = await Promise.race([community.get(trackKeyFor(t)), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
    if (!votes) return '';
    const no = new Set(blocked());
    const count = new Map<string, number>();
    for (const id of Object.values(votes)) if (typeof id === 'string' && /^[\w-]{11}$/.test(id) && !no.has(id)) count.set(id, (count.get(id) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  } catch {
    return '';
  }
}
const trackKeyFor = (t: Track) => (t.dz ? `dz:${t.dz}` : `q:${norm(t.artist)}|${norm(t.title)}`);

/**
 * El vídeo elegido no se deja insertar: lo descarta y devuelve el siguiente candidato
 * de la misma búsqueda (sin gastar cupo), o '' si no quedan.
 */
export function nextCandidate(t: Track, badId: string) {
  markBlocked(badId);
  unpin(t, badId);
  const k = trackKeyFor(t);
  const list = asList(resolvedMap()[k]).filter((x) => x !== badId);
  setResolved(k, list);
  return list[0] || '';
}

interface Candidate {
  id: string;
  title: string;
  channel: string;
  /** null = no se sabe; -1 = no se deja insertar */
  durationMs: number | null;
}

export interface Version extends Candidate {
  score: number;
}

/** Ordena los vídeos encontrados según lo que se parecen a la canción buscada. */
function rank(t: Track, items: Candidate[]) {
  return rankFull(t, items).map((x) => x.id);
}

function rankFull(t: Track, items: Candidate[]): Version[] {
  const wantT = coreTitle(t.title);
  const wantA = norm(t.artist);
  const origHasBad = BAD.filter((b) => hasBad(`${norm(t.title)} ${wantA}`, b));
  const all = items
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
      for (const b of BAD) if (hasBad(`${title} ${ch}`, b) && !origHasBad.includes(b)) score -= 6;
      // Banderas en el título: casi siempre un doblaje a otro idioma
      if (/\p{Regional_Indicator}{2}/u.test(it.title)) score -= 6;
      if (/vevo$/.test(ch) || /official audio|audio oficial/.test(title)) score += 4;
      const d = it.durationMs;
      if (d === -1) score -= 20;
      else if (d != null && d > 0) {
        if (t.durationMs) {
          const diff = Math.abs(d - t.durationMs);
          // La duración del catálogo es la de la canción original: ±4 s es casi seguro la buena
          if (diff <= 4000) score += 10;
          else if (diff <= 8000) score += 1;
          else if (diff <= 15000) score -= 6; // seguramente con intro o final de vídeo
          else if (diff > 60000) return null; // recopilatorios, bucles de 1 hora, versiones extendidas: nunca
          else if (diff > 45000) score -= 14;
          else score -= 10;
        } else if (d > 15 * 60 * 1000) return null; // recopilatorios de una hora
      }
      return { ...it, score };
    })
    .filter((x): x is Version => x != null)
    .sort((a, b) => b.score - a.score);
  const good = all.filter((x) => x.score > -2);
  // Si ninguna convence, mejor la menos mala que nada
  return good.length ? good : all.slice(0, 3);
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

/** Las dos búsquedas rápidas juntas y sin repetidos. */
async function searchBoth(t: Track): Promise<Candidate[]> {
  // "audio" hace que YouTube saque primero la canción (Topic / audio oficial) que el videoclip
  const [a, b] = await Promise.all([quickSearch(`${t.artist} ${t.title} audio`), quickSearch(`${t.artist} ${t.title}`)]);
  let all = [...a, ...b];
  // Con títulos muy largos (subtítulos, japonés…) YouTube a veces no devuelve nada: se prueba con el título corto
  const short = coreTitle(t.title);
  if (!all.length && short && short !== norm(t.title)) {
    const [c, d] = await Promise.all([quickSearch(`${t.artist} ${short}`), quickSearch(short)]);
    all = [...c, ...d];
  }
  const seen = new Set<string>();
  return all.filter((x) => !seen.has(x.id) && seen.add(x.id));
}

/** Las mejores versiones encontradas para una canción (para "Cambiar versión"). */
export async function versionsFor(t: Track, n = 5): Promise<Version[]> {
  let all = await searchBoth(t);
  // YouTube a veces devuelve la página sin resultados: un segundo intento suele bastar
  if (!all.length) {
    await new Promise((r) => setTimeout(r, 800));
    all = await searchBoth(t);
  }
  const no = new Set(blocked());
  all = all.filter((x) => !no.has(x.id));
  const list = rankFull(t, all);
  if (list.length >= n) return list.slice(0, n);
  // pocas buenas: se completan con el resto, aunque puntúen menos
  // (solo la misma canción: nunca otra del mismo artista)
  const want = coreTitle(t.title);
  const rest = all
    .filter((x) => !list.some((y) => y.id === x.id) && x.durationMs !== -1 && sameSong(want, norm(decode(x.title))))
    .map((x) => ({ ...x, score: -99 }));
  return [...list, ...rest].slice(0, n);
}

/** Encuentra el mejor vídeo de YouTube para una canción del catálogo. */
export async function resolveTrack(t: Track): Promise<Track> {
  const known = knownVideo(t);
  if (known) return { ...t, id: known, thumb: t.thumb || `https://i.ytimg.com/vi/${known}/mqdefault.jpg` };

  const [found, pick] = await Promise.all([searchBoth(t), communityPick(t)]);
  let ids = rank(t, found);
  if (!ids.length && !pick) ids = rank(t, await officialSearch(t));
  if (pick) ids = [pick, ...ids.filter((x) => x !== pick)].slice(0, MAX_IDS);
  if (!ids.length) throw new YtError(`No encuentro "${t.title}" en YouTube.`);
  setResolved(trackKeyFor(t), ids);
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
  warmTimer = window.setTimeout(() => void resolveTrack(t).catch(() => {}), 400);
}
export const coolTrack = () => window.clearTimeout(warmTimer);
