// Listas enlazadas: listas importadas de Spotify, Deezer o YouTube que se mantienen al día solas.
// Cuando la original cambia, aquí entran las canciones nuevas y se van las que se quitaron allí.
// Lo que quitas aquí no vuelve, y lo que añades tú aquí se queda (al final de la lista).
import { detectSource, expandLink, importFile, importFrom, matchAll, remoteList, srcKey } from "./importer";
import type { Item } from "./listFiles";
import { createStore, playlistsStore } from "./store";
import { trackKey, type LinkSource, type Playlist, type Track } from "./types";
import { appHidden } from "./visibility";

/** Cada cuánto se mira la original (YouTube gasta cupo: menos a menudo). */
const EVERY = {
  spotify: 30 * 60_000,
  apple: 60 * 60_000,
  deezer: 30 * 60_000,
  youtube: 6 * 3600_000,
} as const;
/** Al abrir una lista enlazada se comprueba si hace más de esto. */
const ON_OPEN = 5 * 60_000;

/** Qué listas se están actualizando ahora, y el último error de cada una. */
export const linkState = createStore<
  Record<string, { busy?: boolean; error?: string }>
>("onda.linkState", {});

linkState.set({}); // al abrir la app no hay nada a medias

const setState = (id: string, v: { busy?: boolean; error?: string }) =>
  linkState.set((s) => ({ ...s, [id]: v }));

export async function refreshPlaylist(id: string): Promise<void> {
  const p = playlistsStore.get().find((x) => x.id === id);
  if (!p?.link || linkState.get()[id]?.busy) return;
  setState(id, { busy: true });
  try {
    const link = p.link;
    const known = new Map(
      p.tracks.filter((t) => t.src).map((t) => [t.src!, t] as const),
    );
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
    const freshKeys = new Set(fresh.map(trackKey));
    const added = fresh.filter(
      (t) =>
        !known.has(t.src!) &&
        !p.tracks.some((x) => !x.src && trackKey(x) === trackKey(t)),
    ).length;
    // Si la original viene cortada (Spotify solo enseña 100), las que no se ven no se han quitado:
    // se quedan donde estaban, detrás de las que sí se ven.
    if (r.partial)
      for (const t of p.tracks)
        if (t.src && !seen.has(t.src) && !hidden.has(t.src)) {
          seen.add(t.src);
          fresh.push(t);
        }
    const removed = [...known.keys()].filter(
      (k) => !seen.has(k) && !hidden.has(k),
    ).length;
    // la lista pudo cambiar mientras se leía la original: se aplica sobre la última versión
    playlistsStore.set((ps) =>
      ps.map((x) => {
        if (x.id !== id || !x.link) return x;
        // las que añadiste tú (si la original ya la tiene, no se repite)
        const mine = x.tracks.filter(
          (t) => !t.src && !freshKeys.has(trackKey(t)),
        );
        const stillHidden = new Set(x.link.hidden ?? []);
        return {
          ...x,
          tracks: [...fresh.filter((t) => !stillHidden.has(t.src!)), ...mine],
          link: {
            ...x.link,
            syncedAt: now,
            partial: r.partial || undefined,
            last: added || removed ? { added, removed, at: now } : x.link.last,
          },
        };
      }),
    );
    setState(id, {});
  } catch (e) {
    setState(id, { error: (e as Error).message });
    // no reintentar en bucle: se vuelve a probar en la siguiente vuelta
    playlistsStore.set((ps) =>
      ps.map((x) =>
        x.id === id && x.link
          ? { ...x, link: { ...x.link, syncedAt: Date.now() } }
          : x,
      ),
    );
  }
}

/**
 * Enlaza una lista que ya tenías con una de Spotify, Deezer o YouTube. Las canciones que ya
 * estaban y también están en la original se quedan (no se vuelven a buscar); las que solo tenías
 * tú se quedan al final; y entran las que faltan de la original.
 */
export async function linkPlaylist(id: string, url: string) {
  if (detectSource(url) === "short") url = await expandLink(url);
  const source = detectSource(url);
  if (source !== "spotify" && source !== "apple" && source !== "deezer" && source !== "youtube") {
    throw new Error(
      "Pega el enlace de una lista pública de Spotify, Apple Music, Deezer, YouTube o YouTube Music.",
    );
  }
  // qué canciones tiene la original (sin buscarlas todavía)
  let keys: Set<string>;
  setState(id, { busy: true });
  try {
    if (source === "spotify" || source === "apple") {
      const data = await remoteList(source, url);
      keys = new Set(data.tracks.map((t) => srcKey(t.title, t.artist)));
    } else {
      const r = await importFrom(url, () => {});
      keys = new Set(r.tracks.map((t) => t.src!));
    }
  } finally {
    setState(id, {});
  }
  const keyOf = (t: Track) =>
    source === "spotify" || source === "apple" ? srcKey(t.title, t.artist) : trackKey(t);
  playlistsStore.set((ps) =>
    ps.map((p) =>
      p.id !== id
        ? p
        : {
            ...p,
            link: {
              url: url.trim(),
              source: source as LinkSource,
              syncedAt: 0,
            },
            tracks: p.tracks.map((t) => {
              const k = keyOf(t);
              return keys.has(k) ? { ...t, src: k } : { ...t, src: undefined };
            }),
          },
    ),
  );
  await refreshPlaylist(id);
}

/** Canción que entró mal de un archivo: de título tiene el código de Spotify, no el nombre. */
const codeTitle = (t: Track) => /^spotify:(track|episode|local):/i.test(t.title);

/**
 * Rellena una lista enlazada con Spotify o Apple Music con un archivo de la lista entera (de
 * Exportify, por ejemplo), para tener también las canciones que su página pública no enseña.
 * Lo que ya estaba no se vuelve a buscar ni se repite; lo que quitaste aquí no vuelve; las que
 * añadiste tú se quedan al final. Las del archivo quedan unidas a la original, así que nunca se
 * borran por no salir entre las 100 que se ven.
 */
export async function fillFromFile(
  id: string,
  file: File | Item[],
  onProgress: (done: number, total: number) => void,
): Promise<{ added: number; total: number; fixed: number }> {
  const p = playlistsStore.get().find((x) => x.id === id);
  if (!p?.link) throw new Error("Esta lista ya no está enlazada.");
  if (p.link.source !== "spotify" && p.link.source !== "apple")
    throw new Error("Esto es para listas enlazadas con Spotify o Apple Music.");
  // lo que ya tienes, por título y artista: no se vuelve a buscar
  const known = new Map<string, Track>();
  for (const t of p.tracks) if (!codeTitle(t)) known.set(t.src ?? srcKey(t.title, t.artist), t);
  const r = Array.isArray(file) ? await matchAll(file, onProgress, known) : await importFile(file, onProgress, known);
  const now = Date.now();
  const have = new Set(p.tracks.map(trackKey));
  let added = 0;
  let fixed = 0;
  playlistsStore.set((ps) =>
    ps.map((x) => {
      if (x.id !== id || !x.link) return x;
      const hidden = new Set(x.link.hidden ?? []);
      const seen = new Set<string>();
      const used = new Set<string>();
      const fromFile: Track[] = [];
      for (const t of r.tracks) {
        const k = t.src!;
        if (hidden.has(k) || seen.has(k)) continue;
        seen.add(k);
        const tk = trackKey(t);
        if (used.has(tk)) continue;
        used.add(tk);
        if (!have.has(tk)) added++;
        fromFile.push({ ...t, src: k, addedAt: t.addedAt ?? now });
      }
      // las que solo están aquí: añadidas por ti, o de la original pero que no salen en el archivo
      // (y fuera las que entraron mal de un archivo anterior, con el código «spotify:track:…» de título)
      const rest = x.tracks.filter((t) => !codeTitle(t) && !used.has(trackKey(t)) && !(t.src && seen.has(t.src)));
      fixed = x.tracks.length - x.tracks.filter((t) => !codeTitle(t)).length;
      return {
        ...x,
        tracks: [...fromFile, ...rest],
        link: { ...x.link, last: added ? { added, removed: 0, at: now } : x.link.last },
      };
    }),
  );
  return { added, total: r.tracks.length, fixed };
}

const due = (p: Playlist, every = EVERY[p.link!.source]) =>
  Date.now() - p.link!.syncedAt > every;

/** Al abrir una lista enlazada: si hace un rato que no se mira, se mira ahora. */
export function refreshIfStale(id: string) {
  const p = playlistsStore.get().find((x) => x.id === id);
  if (p?.link && due(p, Math.min(ON_OPEN, EVERY[p.link.source])))
    void refreshPlaylist(id);
}

let timer = 0;
/** Mantener al día todas las listas enlazadas mientras la app está abierta. */
export function startLinkedRefresh() {
  if (timer) return () => {};
  const round = async () => {
    if (appHidden()) return;
    for (const p of playlistsStore.get())
      if (p.link && due(p)) await refreshPlaylist(p.id);
  };
  const first = window.setTimeout(round, 20_000);
  timer = window.setInterval(round, 10 * 60_000);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(timer);
    timer = 0;
  };
}

export const sourceName = {
  spotify: "Spotify",
  apple: "Apple Music",
  deezer: "Deezer",
  youtube: "YouTube",
} as const;

export function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return "ahora mismo";
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}
