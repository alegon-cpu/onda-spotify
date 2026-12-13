// Listas enlazadas: listas importadas de Spotify, Deezer o YouTube que se mantienen al día solas.
// Cuando la original cambia, aquí entran las canciones nuevas y se van las que se quitaron allí.
// Lo que quitas aquí no vuelve, y lo que añades tú aquí se queda (al final de la lista).
import { importFrom } from './importer';
import { createStore, playlistsStore } from './store';
import type { Playlist, Track } from './types';

/** Cada cuánto se mira la original (YouTube gasta cupo: menos a menudo). */
const EVERY = { spotify: 30 * 60_000, deezer: 30 * 60_000, youtube: 6 * 3600_000 } as const;
/** Al abrir una lista enlazada se comprueba si hace más de esto. */
const ON_OPEN = 5 * 60_000;

/** Qué listas se están actualizando ahora, y el último error de cada una. */
export const linkState = createStore<Record<string, { busy?: boolean; error?: string }>>('onda.linkState', {});

linkState.set({}); // al abrir la app no hay nada a medias

const setState = (id: string, v: { busy?: boolean; error?: string }) => linkState.set((s) => ({ ...s, [id]: v }));

export async function refreshPlaylist(id: string): Promise<void> {
  const p = playlistsStore.get().find((x) => x.id === id);
  if (!p?.link || linkState.get()[id]?.busy) return;
  setState(id, { busy: true });
  try {
    const link = p.link;
    const known = new Map(p.tracks.filter((t) => t.src).map((t) => [t.src!, t] as const));
    const r = await importFrom(link.url, () => {}, known);
    const hidden = new Set(link.hidden ?? []);
    const now = Date.now();
    const fresh: Track[] = [];
    const seen = new Set<string>();
    for (const t of r.tracks) {
      if (!t.src || hidden.has(t.src) || seen.has(t.src)) continue;
      seen.add(t.src);
      const had = known.get(t.src);
      fresh.push(had ?? { ...t, addedAt: now });
    }
    const added = fresh.filter((t) => !known.has(t.src!)).length;
    const removed = [...known.keys()].filter((k) => !seen.has(k) && !hidden.has(k)).length;
    // la lista pudo cambiar mientras se leía la original: se aplica sobre la última versión
    playlistsStore.set((ps) =>
      ps.map((x) => {
        if (x.id !== id || !x.link) return x;
        const mine = x.tracks.filter((t) => !t.src); // las que añadiste tú
        const stillHidden = new Set(x.link.hidden ?? []);
        return {
          ...x,
          tracks: [...fresh.filter((t) => !stillHidden.has(t.src!)), ...mine],
          link: { ...x.link, syncedAt: now, last: added || removed ? { added, removed, at: now } : x.link.last },
        };
      }),
    );
    setState(id, {});
  } catch (e) {
    setState(id, { error: (e as Error).message });
    // no reintentar en bucle: se vuelve a probar en la siguiente vuelta
    playlistsStore.set((ps) => ps.map((x) => (x.id === id && x.link ? { ...x, link: { ...x.link, syncedAt: Date.now() } } : x)));
  }
}

const due = (p: Playlist, every = EVERY[p.link!.source]) => Date.now() - p.link!.syncedAt > every;

/** Al abrir una lista enlazada: si hace un rato que no se mira, se mira ahora. */
export function refreshIfStale(id: string) {
  const p = playlistsStore.get().find((x) => x.id === id);
  if (p?.link && due(p, Math.min(ON_OPEN, EVERY[p.link.source]))) void refreshPlaylist(id);
}

let timer = 0;
/** Mantener al día todas las listas enlazadas mientras la app está abierta. */
export function startLinkedRefresh() {
  if (timer) return () => {};
  const round = async () => {
    if (document.hidden) return;
    for (const p of playlistsStore.get()) if (p.link && due(p)) await refreshPlaylist(p.id);
  };
  const first = window.setTimeout(round, 20_000);
  timer = window.setInterval(round, 10 * 60_000);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
    timer = 0;
  };
}

export const sourceName = { spotify: 'Spotify', deezer: 'Deezer', youtube: 'YouTube' } as const;

export function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return 'ahora mismo';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}
