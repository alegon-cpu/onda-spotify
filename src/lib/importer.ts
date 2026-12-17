// Importar listas de otras apps: Spotify, Apple Music, YouTube / YouTube Music, Deezer, una lista de
// texto o un archivo (CSV de cualquier app o de herramientas como Exportify/TuneMyMusic/Soundiiz,
// M3U, XSPF o la biblioteca de iTunes/Música).
import { catalog, fromDz, type DzTrack } from './deezer';
import { playlistIdFromUrl, youtubePlaylist } from './youtube';
import { trackKey, type LinkSource, type Track } from './types';
import { parseCsv, parseM3u, parseXml, type Item } from './listFiles';

export type Source = 'spotify' | 'apple' | 'youtube' | 'deezer' | 'short' | 'text';

export interface Imported {
  name: string;
  tracks: Track[];
  /** canciones que no se encontraron en el catálogo (se buscarán en YouTube al sonar) */
  unmatched: number;
  /** se puede enlazar (mantener al día con la original) */
  link?: LinkSource;
  /** enlace completo de la lista (si se pegó uno corto de compartir) */
  url?: string;
  /** la original tiene más canciones de las que se han podido leer (Spotify sin su API: 100) */
  partial?: boolean;
}

export function detectSource(input: string): Source | null {
  const s = input.trim();
  if (!s) return null;
  // enlaces cortos de «Compartir» de las apps de Deezer y Spotify
  if (/^https:\/\/(link\.deezer\.com|deezer\.page\.link|dzr\.page\.link|spotify\.link|spotify\.app\.link)\//.test(s)) return 'short';
  if (/open\.spotify\.com\/|^spotify:/.test(s)) return 'spotify';
  if (/^https:\/\/(?:embed\.)?music\.apple\.com\/([a-z]{2}\/)?(playlist|album)\//.test(s)) return 'apple';
  if (playlistIdFromUrl(s)) return 'youtube';
  if (/deezer\.com\/(?:\w+\/)?(playlist|album)\/\d+/.test(s)) return 'deezer';
  if (/^https?:\/\//.test(s)) return null;
  return 'text';
}

const simplify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s*[([].*?[)\]]/g, '')
    .replace(/\s+-\s+.*$/, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Busca la canción en el catálogo (gratis) para tener portada y artista; si no, queda como búsqueda. */
async function match(title: string, artist: string, durationMs = 0): Promise<{ track: Track; ok: boolean }> {
  const wantT = simplify(title);
  const wantA = simplify(artist);
  const pick = (list: DzTrack[]) =>
    list
      .map((t) => {
        let score = 0;
        const tt = simplify(t.title);
        if (tt === wantT) score += 6;
        else if (tt.includes(wantT) || wantT.includes(tt)) score += 3;
        if (simplify(t.artist?.name ?? '') === wantA) score += 5;
        else if (simplify(t.artist?.name ?? '').includes(wantA) || wantA.includes(simplify(t.artist?.name ?? ''))) score += 2;
        if (durationMs && t.duration) score += Math.abs(t.duration * 1000 - durationMs) < 5000 ? 3 : -2;
        return { t, score };
      })
      .sort((a, b) => b.score - a.score)
      .find((x) => x.score >= 6)?.t;
  try {
    const q = artist ? `artist:"${artist}" track:"${title.replace(/"/g, '')}"` : title;
    let hit = pick(await catalog.searchTracks(q, 5));
    if (!hit) hit = pick(await catalog.searchTracks(`${artist} ${title}`, 5));
    if (hit) return { track: fromDz(hit), ok: true };
  } catch {
    /* sin catálogo: queda como búsqueda */
  }
  return { track: { id: '', title, artist, thumb: '', durationMs }, ok: false };
}

/** Clave de una canción de la lista original (título + artista simplificados). */
export const srcKey = (title: string, artist: string) => `${simplify(title)}|${simplify(artist)}`;

export async function matchAll(
  items: { title: string; artist: string; durationMs?: number }[],
  onProgress: (done: number, total: number) => void,
  known?: Map<string, Track>,
) {
  const out: Track[] = new Array(items.length);
  let done = 0;
  let unmatched = 0;
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const key = srcKey(items[i].title, items[i].artist);
      const had = known?.get(key);
      if (had) {
        // ya la tenías: se usa tal cual, unida a la original (clave de título y artista)
        out[i] = had.src === key ? had : { ...had, src: key };
        onProgress(++done, items.length);
        continue;
      }
      const r = await match(items[i].title, items[i].artist, items[i].durationMs);
      out[i] = { ...r.track, src: key };
      if (!r.ok) unmatched++;
      onProgress(++done, items.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { tracks: out, unmatched };
}

/** "Artista - Canción" (o "Canción - Artista" si se marca) por línea. */
function parseText(text: string) {
  return text
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith('#'))
    .map((l) => l.replace(/^\s*(\d+[.)]\s*|[-*•]\s+)/, '').trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: l };
    });
}

/**
 * Lee una lista de Spotify, YouTube, Deezer o texto. `known` son canciones ya buscadas antes
 * (por su clave de origen), para no volver a buscarlas al actualizar una lista enlazada.
 */
export async function importFrom(input: string, onProgress: (done: number, total: number) => void, known?: Map<string, Track>): Promise<Imported> {
  const s = input.trim();
  switch (detectSource(s)) {
    case 'short': {
      const full = await expandLink(s);
      if (detectSource(full) === 'short' || !detectSource(full) || detectSource(full) === 'text') throw new Error('Ese enlace no lleva a una lista que se pueda importar.');
      return { ...(await importFrom(full, onProgress, known)), url: full };
    }
    case 'spotify':
    case 'apple': {
      // muchas canciones sueltas (copiadas de la app de Spotify): se lee cada una
      const ids = spotifyTrackIds(s);
      if (ids.length > 1) {
        const { items, failed } = await spotifyTracks(ids, (d, t) => onProgress(d, t));
        if (!items.length) throw new Error('No se ha podido leer ninguna de esas canciones de Spotify.');
        const { tracks, unmatched } = await matchAll(items, onProgress, known);
        return { name: 'Canciones de Spotify', tracks, unmatched: unmatched + failed };
      }
      const src = detectSource(s) as 'spotify' | 'apple';
      const data = await remoteList(src, s);
      const { tracks, unmatched } = await matchAll(data.tracks, onProgress, known);
      return { name: data.name, tracks, unmatched, link: src, partial: !!data.partial };
    }
    case 'youtube': {
      const { name, tracks } = await youtubePlaylist(playlistIdFromUrl(s)!, (n) => onProgress(n, 0));
      if (!tracks.length) throw new Error('La lista de YouTube está vacía o sus vídeos no se pueden reproducir fuera de YouTube.');
      return { name, tracks: tracks.map((t) => ({ ...t, src: trackKey(t) })), unmatched: 0, link: 'youtube' };
    }
    case 'deezer': {
      const [, kind, id] = /deezer\.com\/(?:\w+\/)?(playlist|album)\/(\d+)/.exec(s)!;
      if (kind === 'album') {
        const al = await catalog.album(+id);
        return { name: al.title, tracks: (al.tracks?.data ?? []).map((t) => fromDz(t, al)).map((t) => ({ ...t, src: trackKey(t) })), unmatched: 0, link: 'deezer' };
      }
      const pl = await catalog.playlist(+id);
      const list = [...(pl.tracks?.data ?? [])];
      // las listas largas vienen por partes: se piden las que faltan (hasta 2000 canciones)
      const total = Math.min(2000, (pl as { nb_tracks?: number }).nb_tracks ?? 0);
      while (list.length < total) {
        const more = await catalog.playlistTracks(+id, list.length);
        if (!more.length) break;
        list.push(...more);
        onProgress(list.length, 0);
      }
      return { name: pl.title, tracks: list.map((t) => fromDz(t)).map((t) => ({ ...t, src: trackKey(t) })), unmatched: 0, link: 'deezer' };
    }
    case 'text': {
      const items = parseText(s);
      const { tracks, unmatched } = await matchAll(items, onProgress);
      const title = /^#\s*(.+)$/m.exec(s)?.[1].trim();
      return { name: title || 'Lista importada', tracks, unmatched };
    }
    default:
      throw new Error('Pega un enlace de Spotify, Apple Music, YouTube, YouTube Music o Deezer, o una lista de canciones.');
  }
}

/** Abre un enlace corto de compartir (lo hace el servidor) y devuelve el enlace completo. */
export async function expandLink(url: string): Promise<string> {
  const r = await fetch(`/api/expand?url=${encodeURIComponent(url.trim())}`);
  const data = await r.json().catch(() => ({ error: 'No se pudo abrir el enlace.' }));
  if (!r.ok || data.error || !data.url) throw new Error(data.error ?? 'No se pudo abrir el enlace.');
  return data.url;
}

/** Ids de canción de Spotify en un texto (enlaces open.spotify.com/track/… o spotify:track:…), sin repetir. */
export function spotifyTrackIds(text: string): string[] {
  const ids = [...text.matchAll(/(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/g)].map((m) => m[1]);
  return [...new Set(ids)];
}

/**
 * Título, artista y duración de muchas canciones de Spotify (las que copia su app con Ctrl+A y
 * Ctrl+C), de 50 en 50. Así se lee una lista entera sin el límite de 100 de las listas.
 */
export async function spotifyTracks(ids: string[], onProgress: (done: number, total: number) => void): Promise<{ items: Item[]; failed: number }> {
  const items: Item[] = [];
  let failed = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const r = await fetch(`/api/spotify?tracks=${part.join(',')}`);
    const data = await r.json().catch(() => ({ error: 'No se pudo conectar con Spotify.' }));
    if (!r.ok || data.error) throw new Error(data.error ?? 'No se pudieron leer las canciones de Spotify.');
    for (const t of data.tracks as ({ title: string; artist: string; durationMs: number } | null)[]) {
      if (t) items.push({ title: t.title, artist: t.artist, durationMs: t.durationMs });
      else failed++;
    }
    onProgress(Math.min(i + 50, ids.length), ids.length);
  }
  return { items, failed };
}

const SERVICE = { spotify: 'Spotify', apple: 'Apple Music' } as const;
/** Canciones de una lista de Spotify o Apple Music (las lee una función del servidor). */
export async function remoteList(src: 'spotify' | 'apple', url: string): Promise<{ name: string; tracks: Item[]; partial?: boolean }> {
  const r = await fetch(`/api/${src}?url=${encodeURIComponent(url.trim())}`);
  const data = await r.json().catch(() => ({ error: `No se pudo conectar con ${SERVICE[src]}.` }));
  if (!r.ok || data.error) throw new Error(data.error ?? `No se pudo leer la lista de ${SERVICE[src]}.`);
  if (!data.tracks?.length) throw new Error(`La lista de ${SERVICE[src]} está vacía.`);
  return data;
}

/** Importa un archivo: CSV, TXT, M3U/M3U8, XSPF o XML de iTunes. */
export async function importFile(file: File, onProgress: (done: number, total: number) => void, known?: Map<string, Track>): Promise<Imported> {
  if (file.size > 20_000_000) throw new Error('Ese archivo es demasiado grande.');
  const text = await file.text();
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Lista importada';
  let name = base;
  let items: Item[];
  if (ext === 'm3u' || ext === 'm3u8' || text.startsWith('#EXTM3U')) items = parseM3u(text);
  else if (ext === 'xspf' || ext === 'xml' || /^\s*<\?xml|^\s*<(playlist|plist)/.test(text)) {
    const r = parseXml(text);
    items = r.items;
    if (r.name) name = r.name;
  } else if (ext === 'csv' || ext === 'tsv' || /^[^\n]*[,;\t][^\n]*\n/.test(text) && /title|track|song|t[ií]tulo|canci|name/i.test(text.split('\n', 1)[0])) items = parseCsv(text);
  else items = parseText(text);
  if (!items.length) throw new Error('No he encontrado canciones en ese archivo.');
  if (items.length > 5000) throw new Error('Ese archivo tiene más de 5000 canciones: divídelo en listas más pequeñas.');
  const { tracks, unmatched } = await matchAll(items, onProgress, known);
  return { name, tracks, unmatched };
}
