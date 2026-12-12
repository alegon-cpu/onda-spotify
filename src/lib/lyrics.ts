// Letras de canciones desde LRCLIB (gratis, sin cuenta). Si hay letra sincronizada, cada
// línea lleva su momento de la canción para ir resaltándola mientras suena.
import type { Track } from './types';

export interface Lyrics {
  synced: { ms: number; text: string }[] | null;
  plain: string | null;
  instrumental: boolean;
}
interface LrcItem {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
  duration?: number;
}

const API = 'https://lrclib.net/api';
const KEY = 'onda.lyrics';
const MAX = 80;

const clean = (s: string) =>
  s
    .replace(/\s*[([](?:feat|ft|with|prod|official|video|audio|lyrics?|letra|remaster)[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(?:remaster|live|en vivo).*$/i, '')
    .trim();

export function parseLrc(lrc: string) {
  const out: { ms: number; text: string }[] = [];
  for (const line of lrc.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push({ ms: Math.round((+m[1] * 60 + +m[2]) * 1000), text });
  }
  return out.sort((a, b) => a.ms - b.ms);
}

function toLyrics(x: LrcItem | null): Lyrics | null {
  if (!x) return null;
  const synced = x.syncedLyrics ? parseLrc(x.syncedLyrics) : null;
  return { synced: synced?.length ? synced : null, plain: x.plainLyrics || null, instrumental: !!x.instrumental };
}

function readCache(): Record<string, Lyrics | null> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}
const mem = new Map<string, Promise<Lyrics | null>>();

/** Letra de la canción, o null si no hay. */
export function getLyrics(t: Track): Promise<Lyrics | null> {
  const artist = t.artist.split(/,|&| x | feat\.? /i)[0].trim();
  const title = clean(t.title);
  const k = `${artist}|${title}`.toLowerCase();
  const cached = readCache();
  if (k in cached) return Promise.resolve(cached[k]);
  const running = mem.get(k);
  if (running) return running;

  const p = (async () => {
    const q = new URLSearchParams({ artist_name: artist, track_name: title });
    if (t.durationMs) q.set('duration', String(Math.round(t.durationMs / 1000)));
    let found: LrcItem | null = null;
    const r = await fetch(`${API}/get?${q}`);
    if (r.ok) found = await r.json();
    if (!found || (!found.syncedLyrics && !found.plainLyrics && !found.instrumental)) {
      // Sin coincidencia exacta: búsqueda más flexible, prefiriendo las sincronizadas
      const s = await fetch(`${API}/search?${new URLSearchParams({ artist_name: artist, track_name: title })}`);
      const list: LrcItem[] = s.ok ? await s.json() : [];
      const dur = t.durationMs / 1000;
      const near = (x: LrcItem) => !dur || !x.duration || Math.abs(x.duration - dur) < 8;
      found = list.find((x) => x.syncedLyrics && near(x)) ?? list.find((x) => x.plainLyrics && near(x)) ?? list.find((x) => x.syncedLyrics) ?? null;
    }
    const res = toLyrics(found);
    const all = readCache();
    all[k] = res;
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) delete all[old];
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* lleno */
    }
    return res;
  })().finally(() => mem.delete(k));
  // si falla la red no se guarda nada y se puede reintentar
  mem.set(k, p);
  return p;
}
