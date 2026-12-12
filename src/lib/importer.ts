// Importar listas de otras apps: Spotify, YouTube / YouTube Music, Deezer o una lista de texto.
import { catalog, fromDz, type DzTrack } from './deezer';
import { playlistIdFromUrl, youtubePlaylist } from './youtube';
import type { Track } from './types';

export type Source = 'spotify' | 'youtube' | 'deezer' | 'text';

export interface Imported {
  name: string;
  tracks: Track[];
  /** canciones que no se encontraron en el catálogo (se buscarán en YouTube al sonar) */
  unmatched: number;
}

export function detectSource(input: string): Source | null {
  const s = input.trim();
  if (!s) return null;
  if (/open\.spotify\.com\/|^spotify:/.test(s)) return 'spotify';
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

async function matchAll(items: { title: string; artist: string; durationMs?: number }[], onProgress: (done: number, total: number) => void) {
  const out: Track[] = new Array(items.length);
  let done = 0;
  let unmatched = 0;
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const r = await match(items[i].title, items[i].artist, items[i].durationMs);
      out[i] = r.track;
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

export async function importFrom(input: string, onProgress: (done: number, total: number) => void): Promise<Imported> {
  const s = input.trim();
  switch (detectSource(s)) {
    case 'spotify': {
      const r = await fetch(`/api/spotify?url=${encodeURIComponent(s)}`);
      const data = await r.json().catch(() => ({ error: 'No se pudo conectar con Spotify.' }));
      if (!r.ok || data.error) throw new Error(data.error ?? 'No se pudo leer la lista de Spotify.');
      if (!data.tracks.length) throw new Error('La lista de Spotify está vacía.');
      const { tracks, unmatched } = await matchAll(data.tracks, onProgress);
      return { name: data.name, tracks, unmatched };
    }
    case 'youtube': {
      const { name, tracks } = await youtubePlaylist(playlistIdFromUrl(s)!, (n) => onProgress(n, 0));
      if (!tracks.length) throw new Error('La lista de YouTube está vacía o sus vídeos no se pueden reproducir fuera de YouTube.');
      return { name, tracks, unmatched: 0 };
    }
    case 'deezer': {
      const [, kind, id] = /deezer\.com\/(?:\w+\/)?(playlist|album)\/(\d+)/.exec(s)!;
      if (kind === 'album') {
        const al = await catalog.album(+id);
        return { name: al.title, tracks: (al.tracks?.data ?? []).map((t) => fromDz(t, al)), unmatched: 0 };
      }
      const pl = await catalog.playlist(+id);
      return { name: pl.title, tracks: (pl.tracks?.data ?? []).map((t) => fromDz(t)), unmatched: 0 };
    }
    case 'text': {
      const items = parseText(s);
      const { tracks, unmatched } = await matchAll(items, onProgress);
      const title = /^#\s*(.+)$/m.exec(s)?.[1].trim();
      return { name: title || 'Lista importada', tracks, unmatched };
    }
    default:
      throw new Error('Pega un enlace de Spotify, YouTube, YouTube Music o Deezer, o una lista de canciones.');
  }
}
