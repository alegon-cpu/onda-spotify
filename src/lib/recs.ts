// Recomendaciones personalizadas a partir de lo que escuchas (historial + favoritos).
import { catalog, findArtistId, fromDz, bigPicture, type DzAlbum, type DzArtist } from './deezer';
import { favoritesStore, playlistsStore, playsStore } from './store';
import type { Track } from './types';

export interface Mix {
  key: string; // "artist:123" | "discover"
  title: string;
  subtitle: string;
  image?: string;
  hue: number;
}
export type Shelf =
  | { id: string; title: string; subtitle?: string; kind: 'tracks'; items: Track[] }
  | { id: string; title: string; subtitle?: string; kind: 'artists'; items: DzArtist[] }
  | { id: string; title: string; subtitle?: string; kind: 'albums'; items: DzAlbum[] }
  | { id: string; title: string; subtitle?: string; kind: 'mixes'; items: Mix[] };

export interface Seed { name: string; id?: number; weight: number; image?: string }

const DAY = 86400000;
const norm = (s: string) => s.toLowerCase().trim();

export function hueOf(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** Semilla aleatoria estable (cambia cada semana) para que los mixes no bailen en cada carga. */
function rng(seedStr: string) {
  let s = hueOf(seedStr + Math.floor(Date.now() / (7 * DAY))) * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}
function shuffle<T>(a: T[], seed: string) {
  const r = rng(seed);
  const c = a.slice();
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

/** Artistas que más escuchas, ponderando lo reciente (vida media 30 días) y tus favoritos. */
export function topSeeds(limit = 5): Seed[] {
  const now = Date.now();
  const m = new Map<string, Seed>();
  for (const p of playsStore.get()) {
    const w = (p.ms / 60000) * Math.pow(0.5, (now - p.ts) / (30 * DAY));
    const k = norm(p.artist);
    const s = m.get(k) ?? { name: p.artist, id: p.artistId, weight: 0 };
    s.weight += w;
    s.id ??= p.artistId;
    m.set(k, s);
  }
  for (const f of favoritesStore.get()) {
    const k = norm(f.artist);
    const s = m.get(k) ?? { name: f.artist, id: f.artistId, weight: 0 };
    s.weight += 3;
    s.id ??= f.artistId;
    m.set(k, s);
  }
  // Tus listas también cuentan (sobre todo si las has importado y aún no hay historial)
  const fromLists = new Map<string, number>();
  for (const p of playlistsStore.get())
    for (const t of p.tracks) {
      const k = norm(t.artist);
      if (!k) continue;
      const used = fromLists.get(k) ?? 0;
      if (used >= 8) continue;
      fromLists.set(k, used + 1);
      const s = m.get(k) ?? { name: t.artist, id: t.artistId, weight: 0 };
      s.weight += 0.6;
      s.id ??= t.artistId;
      m.set(k, s);
    }
  return [...m.values()].filter((s) => s.name).sort((a, b) => b.weight - a.weight).slice(0, limit);
}

function heard() {
  const keys = new Set<string>();
  const artists = new Set<string>();
  for (const p of playsStore.get()) {
    keys.add(norm(`${p.artist}|${p.title}`));
    artists.add(norm(p.artist));
  }
  for (const f of [...favoritesStore.get(), ...playlistsStore.get().flatMap((p) => p.tracks)]) {
    keys.add(norm(`${f.artist}|${f.title}`));
    artists.add(norm(f.artist));
  }
  return { keys, artists };
}

function recentTracks(limit = 20): Track[] {
  const out: Track[] = [];
  const seen = new Set<string>();
  const plays = playsStore.get();
  for (let i = plays.length - 1; i >= 0 && out.length < limit; i--) {
    const p = plays[i];
    const k = norm(`${p.artist}|${p.title}`);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ id: p.id, title: p.title, artist: p.artist, thumb: p.thumb, cover: p.cover, artistId: p.artistId, durationMs: 0 });
  }
  return out;
}

async function withIds(seeds: Seed[]) {
  return Promise.all(seeds.map(async (s) => ({ ...s, id: s.id ?? (await findArtistId(s.name)) })));
}

const HOME_KEY = 'onda.home2';
const HOME_TTL = 6 * 3600 * 1000;

export function cachedHome(): Shelf[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(HOME_KEY) || 'null');
    return v?.shelves ?? null;
  } catch {
    return null;
  }
}

/** Construye la portada. Si hay una versión reciente guardada la devuelve sin llamar a la red. */
export async function buildHome(force = false): Promise<Shelf[]> {
  const playsCount = playsStore.get().length;
  try {
    const v = JSON.parse(localStorage.getItem(HOME_KEY) || 'null');
    if (!force && v && Date.now() - v.at < HOME_TTL && v.plays === playsCount) return v.shelves;
  } catch {
    /* nada */
  }

  const shelves: Shelf[] = [];
  const recent = recentTracks();
  if (recent.length) shelves.push({ id: 'recent', title: 'Escuchado recientemente', kind: 'tracks', items: recent });

  const seeds = (await withIds(topSeeds(5))).filter((s) => s.id);
  const { keys, artists } = heard();

  if (seeds.length) {
    const info = await Promise.all(seeds.map((s) => catalog.artist(s.id!).catch(() => null)));
    const related = await Promise.all(seeds.map((s) => catalog.related(s.id!, 15).catch(() => [] as DzArtist[])));

    // Tus mixes
    const mixes: Mix[] = seeds.slice(0, 4).map((s, i) => ({
      key: `artist:${s.id}`,
      title: `Mix de ${s.name}`,
      subtitle: related[i].slice(0, 3).map((a) => a.name).join(', ') + (related[i].length ? ' y más' : ''),
      image: info[i] ? bigPicture(info[i]!) : undefined,
      hue: hueOf(s.name),
    }));
    mixes.unshift({ key: 'discover', title: 'Descubrimiento semanal', subtitle: 'Música nueva elegida para ti. Cambia cada lunes.', hue: 265 });
    shelves.push({ id: 'mixes', title: 'Tus mixes', subtitle: 'Hechos con lo que más escuchas', kind: 'mixes', items: mixes });

    // Porque escuchas X
    const first = seeds[0];
    const rel0 = related[0].filter((a) => !artists.has(norm(a.name))).slice(0, 6);
    const tops = await Promise.all(rel0.map((a) => catalog.artistTop(a.id, 3).catch(() => [])));
    const because = shuffle(tops.flat().map((t) => fromDz(t)).filter((t) => !keys.has(norm(`${t.artist}|${t.title}`))), first.name).slice(0, 16);
    if (because.length) shelves.push({ id: 'because', title: `Porque escuchas ${first.name}`, kind: 'tracks', items: because });

    // Porque escuchas (segundo artista)
    if (seeds[1]) {
      const rel1 = related[1].filter((a) => !artists.has(norm(a.name)) && !rel0.some((x) => x.id === a.id)).slice(0, 6);
      const tops1 = await Promise.all(rel1.map((a) => catalog.artistTop(a.id, 3).catch(() => [])));
      const because1 = shuffle(tops1.flat().map((t) => fromDz(t)).filter((t) => !keys.has(norm(`${t.artist}|${t.title}`))), seeds[1].name).slice(0, 16);
      if (because1.length) shelves.push({ id: 'because2', title: `Porque escuchas ${seeds[1].name}`, kind: 'tracks', items: because1 });
    }

    // Basado en tus listas (las dos más grandes)
    const bigLists = [...playlistsStore.get()].filter((p) => p.tracks.length >= 5).sort((a, b) => b.tracks.length - a.tracks.length).slice(0, 2);
    for (const pl of bigLists) {
      const recs = await recommendForList(pl.tracks, pl.id).catch(() => []);
      if (recs.length) shelves.push({ id: `list:${pl.id}`, title: `Basado en «${pl.name}»`, subtitle: 'Canciones nuevas que pegan con tu lista', kind: 'tracks', items: recs.slice(0, 16) });
    }

    // Artistas que te pueden gustar
    const score = new Map<number, { a: DzArtist; n: number }>();
    related.forEach((list) => list.forEach((a, i) => {
      if (artists.has(norm(a.name))) return;
      const e = score.get(a.id) ?? { a, n: 0 };
      e.n += 1 + (15 - i) / 15;
      score.set(a.id, e);
    }));
    const suggested = [...score.values()].sort((x, y) => y.n - x.n).map((e) => e.a).slice(0, 14);
    if (suggested.length) shelves.push({ id: 'artists', title: 'Artistas que te pueden gustar', kind: 'artists', items: suggested });

    // Tus artistas favoritos
    const mine = info.filter(Boolean) as DzArtist[];
    if (mine.length) shelves.push({ id: 'yours', title: 'Tus artistas', kind: 'artists', items: mine });

    // Novedades de tus artistas
    const albums = await Promise.all(seeds.slice(0, 4).map((s) => catalog.artistAlbums(s.id!).catch(() => [] as DzAlbum[])));
    const fresh = albums
      .flatMap((list, i) => list.map((a) => ({ ...a, artist: a.artist ?? info[i] ?? undefined })))
      .filter((a) => a.release_date)
      .sort((a, b) => (b.release_date! > a.release_date! ? 1 : -1))
      .slice(0, 12);
    if (fresh.length) shelves.push({ id: 'fresh', title: 'Lo último de tus artistas', kind: 'albums', items: fresh });
  }

  const [chart, chartArtists, chartAlbums] = await Promise.all([
    catalog.chartTracks().catch(() => []),
    catalog.chartArtists().catch(() => []),
    catalog.chartAlbums().catch(() => []),
  ]);
  if (chart.length) shelves.push({ id: 'chart', title: 'Lo más escuchado ahora', subtitle: 'Las canciones del momento', kind: 'tracks', items: chart.map((t) => fromDz(t)) });
  if (!seeds.length && chartArtists.length) shelves.push({ id: 'chartArtists', title: 'Artistas del momento', kind: 'artists', items: chartArtists });
  if (chartAlbums.length) shelves.push({ id: 'chartAlbums', title: 'Álbumes en tendencia', kind: 'albums', items: chartAlbums });

  localStorage.setItem(HOME_KEY, JSON.stringify({ at: Date.now(), plays: playsCount, shelves }));
  return shelves;
}

/** Canciones de un mix ("artist:ID" o "discover"). También sirve como "radio" de un artista. */
export async function buildMix(key: string): Promise<Track[]> {
  const { keys, artists } = heard();
  if (key === 'discover') {
    const seeds = (await withIds(topSeeds(5))).filter((s) => s.id);
    const rel = (await Promise.all(seeds.map((s) => catalog.related(s.id!, 10).catch(() => [] as DzArtist[])))).flat();
    const fresh = [...new Map(rel.filter((a) => !artists.has(norm(a.name))).map((a) => [a.id, a])).values()];
    const picks = shuffle(fresh, 'discover').slice(0, 24);
    const tops = await Promise.all(picks.map((a) => catalog.artistTop(a.id, 3).catch(() => [])));
    const tracks = tops.map((list, i) => shuffle(list, String(picks[i].id))[0]).filter(Boolean).map((t) => fromDz(t));
    return tracks.filter((t) => !keys.has(norm(`${t.artist}|${t.title}`))).slice(0, 25);
  }
  if (key.startsWith('genre:')) {
    const gid = Number(key.split(':')[1]);
    const r = await import('./deezer').then((m) => m.dz<{ data: DzArtist[] }>(`/genre/${gid}/artists`));
    const picks = shuffle(r.data ?? [], key).slice(0, 15);
    const tops = await Promise.all(picks.map((a) => catalog.artistTop(a.id, 2).catch(() => [])));
    return shuffle(tops.flat(), key + 't').map((t) => fromDz(t));
  }
  if (key.startsWith('chart')) {
    return (await catalog.chartTracks()).map((t) => fromDz(t));
  }
  const id = Number(key.split(':')[1]);
  const [own, rel] = await Promise.all([catalog.artistTop(id, 8).catch(() => []), catalog.related(id, 10).catch(() => [] as DzArtist[])]);
  const relTops = await Promise.all(rel.slice(0, 10).map((a) => catalog.artistTop(a.id, 3).catch(() => [])));
  const pool = shuffle([...relTops.flat()], key);
  const mine = shuffle(own, key + 'own');
  // Mezcla: 1 del artista cada 2 de similares
  const out: Track[] = [];
  while (out.length < 30 && (mine.length || pool.length)) {
    if (mine.length) out.push(fromDz(mine.shift()!));
    for (let k = 0; k < 2 && pool.length; k++) out.push(fromDz(pool.shift()!));
  }
  return out;
}

/** Para la reproducción automática al acabar la cola. */
export async function radioFor(t: Track): Promise<Track[]> {
  const id = t.artistId ?? (await findArtistId(t.artist));
  if (!id) return [];
  const list = await buildMix(`artist:${id}`);
  return list.filter((x) => norm(x.title) !== norm(t.title));
}

/**
 * Canciones recomendadas para una lista (como las "Recomendadas" de Spotify): artistas parecidos
 * a los de la lista y alguna más de sus propios artistas, sin repetir lo que ya tiene.
 * `round` cambia la selección al pulsar "Actualizar".
 */
export async function recommendForList(tracks: Track[], seed: string, round = 0): Promise<Track[]> {
  if (!tracks.length) return [];
  const inList = new Set(tracks.map((t) => norm(`${t.artist}|${t.title}`)));
  const count = new Map<string, { name: string; id?: number; n: number }>();
  for (const t of tracks) {
    const k = norm(t.artist);
    if (!k) continue;
    const e = count.get(k) ?? { name: t.artist, id: t.artistId, n: 0 };
    e.n++;
    e.id ??= t.artistId;
    count.set(k, e);
  }
  const top = shuffle([...count.values()].sort((a, b) => b.n - a.n).slice(0, 8), `${seed}${round}`).slice(0, 4);
  const withId = (await Promise.all(top.map(async (a) => ({ ...a, id: a.id ?? (await findArtistId(a.name)) })))).filter((a) => a.id);
  const related = (await Promise.all(withId.map((a) => catalog.related(a.id!, 8).catch(() => [] as DzArtist[])))).flat();
  const fresh = shuffle([...new Map(related.filter((a) => !count.has(norm(a.name))).map((a) => [a.id, a])).values()], `${seed}r${round}`).slice(0, 8);
  const [relTops, ownTops] = await Promise.all([
    Promise.all(fresh.map((a) => catalog.artistTop(a.id, 3).catch(() => []))),
    Promise.all(withId.slice(0, 2).map((a) => catalog.artistTop(a.id!, 8).catch(() => []))),
  ]);
  const pool = [...relTops.flatMap((l) => shuffle(l, `${seed}${round}`).slice(0, 2)), ...ownTops.flatMap((l) => shuffle(l, `${seed}o${round}`).slice(0, 2))].map((t) => fromDz(t));
  const seen = new Set<string>();
  return shuffle(pool, `${seed}p${round}`).filter((t) => {
    const k = norm(`${t.artist}|${t.title}`);
    if (inList.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 20);
}
