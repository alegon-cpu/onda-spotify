// Portadas para canciones que no tienen (p. ej. las importadas que Deezer no reconoció al importar).
// Se buscan en Deezer de una en una, solo cuando la canción se ve en pantalla, y el resultado se
// guarda: en la caché y en tus listas y favoritos, para no tener que buscarla otra vez.
import { catalog } from './deezer';
import { favoritesStore, playlistsStore } from './store';
import { NO_ART, art, type Track } from './types';

const KEY = 'onda.art';
const MISS_RETRY = 14 * 24 * 3600 * 1000;
type Entry = { url: string; artistId?: number; at: number };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]|feat\..*$|ft\..*$/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const keyOf = (t: Pick<Track, 'artist' | 'title'>) => `${norm(t.artist)}|${norm(t.title)}`;

let cache: Record<string, Entry> = {};
try {
  cache = JSON.parse(localStorage.getItem(KEY) || '{}');
} catch {
  cache = {};
}
let saveTimer = 0;
const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    // tope: las 3000 más recientes (si no, crece sin fin con cada canción que se ve)
    const keys = Object.keys(cache);
    if (keys.length > 3000)
      cache = Object.fromEntries(Object.entries(cache).sort((x, y) => y[1].at - x[1].at).slice(0, 3000));
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      /* lleno */
    }
  }, 1500);
};

/** Pone la portada encontrada a las canciones guardadas que no tenían (en lote). */
const pending = new Map<string, Entry>();
let patchTimer = 0;
function patchLibrary(k: string, e: Entry) {
  pending.set(k, e);
  clearTimeout(patchTimer);
  patchTimer = window.setTimeout(() => {
    const fix = (list: Track[]) => {
      let changed = false;
      const out = list.map((t) => {
        if (art(t) !== NO_ART) return t;
        const hit = pending.get(keyOf(t));
        if (!hit) return t;
        changed = true;
        return { ...t, cover: hit.url, artistId: t.artistId ?? hit.artistId };
      });
      return changed ? out : list;
    };
    const favs = favoritesStore.get();
    const nf = fix(favs);
    if (nf !== favs) favoritesStore.set(nf);
    const lists = playlistsStore.get();
    let any = false;
    const nl = lists.map((p) => {
      const tracks = fix(p.tracks);
      if (tracks === p.tracks) return p;
      any = true;
      return { ...p, tracks };
    });
    if (any) playlistsStore.set(nl);
    pending.clear();
  }, 2000);
}

/** Portada ya conocida sin pedir nada a la red. */
export function knownArt(t: Track): string {
  const a = art(t);
  if (a !== NO_ART) return a;
  return cache[keyOf(t)]?.url || NO_ART;
}

// Cola: como mucho 3 búsquedas a la vez
const queue: (() => Promise<void>)[] = [];
let active = 0;
const pump = () => {
  while (active < 3 && queue.length) {
    const job = queue.shift()!;
    active++;
    void job().finally(() => {
      active--;
      pump();
    });
  }
};
const inflight = new Map<string, Promise<string>>();

/** Busca la portada de una canción (o '' si no hay). */
export function findArt(t: Track): Promise<string> {
  const k = keyOf(t);
  const c = cache[k];
  if (c && (c.url || Date.now() - c.at < MISS_RETRY)) return Promise.resolve(c.url);
  const running = inflight.get(k);
  if (running) return running;
  const p = new Promise<string>((resolve) => {
    queue.push(async () => {
      let url = '';
      let artistId: number | undefined;
      try {
        const res = await catalog.searchTracks(`${t.artist} ${t.title}`, 5);
        const wantA = norm(t.artist);
        const wantT = norm(t.title);
        const best =
          res.find((r) => norm(r.artist?.name ?? '').includes(wantA) && norm(r.title).includes(wantT)) ??
          res.find((r) => norm(r.artist?.name ?? '').includes(wantA) || wantA.includes(norm(r.artist?.name ?? ''))) ??
          res[0];
        url = best?.album?.cover_big || best?.album?.cover_medium || '';
        artistId = best?.artist?.id;
      } catch {
        /* sin red: se reintenta otro día */
      }
      // Sin resultado en Deezer: la miniatura del vídeo de YouTube si ya se conoce
      if (!url && t.id) url = `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`;
      const e = { url, artistId, at: Date.now() };
      cache[k] = e;
      persist();
      if (url) patchLibrary(k, e);
      inflight.delete(k);
      resolve(url);
    });
    pump();
  });
  inflight.set(k, p);
  return p;
}

/** Versión grande de la portada (para la pantalla Reproduciendo). */
/**
 * Portada de Deezer al tamaño en que se ve (Deezer la sirve a cualquier medida): en una lista,
 * 144 px pesan ~11 KB frente a ~90 KB de la de 500 px, y ocupan mucha menos memoria al dibujarse.
 */
let saver = false;
/** Modo ahorro: las portadas grandes se piden más pequeñas (menos datos y menos memoria). */
export function setArtSaver(on: boolean) {
  saver = on;
}

/** Deezer a veces manda álbumes o artistas sin imagen (null): se enseña el icono de «sin portada» en vez de romper la pantalla */

export function sizedArt(url: string | null | undefined, px: number) {
  if (!url) return NO_ART;
  if (saver) px = Math.min(px, 250);
  return url.replace(/\/(\d{2,4})x\1-/, `/${px}x${px}-`);
}

export function bigArt(url: string | null | undefined) {
  if (!url) return NO_ART;
  if (saver) return sizedArt(url, 250);
  return url
    .replace(/\/(\d{2,3})x\1-/, '/1000x1000-')
    .replace(/\/(mq|hq|sd)default\.jpg$/, '/hqdefault.jpg');
}
