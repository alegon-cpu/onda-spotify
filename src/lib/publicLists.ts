// Listas en la nube de Onda: las tuyas que haces públicas (salen en tu perfil y se pueden compartir
// con un enlace), las de otra gente que guardas (se mantienen al día solas) y las compartidas, en las
// que varias personas añaden y quitan canciones.
//
//   lists/{id}  { owner, ownerName, name, cover, tracks, n, updatedAt, collab, editors, by }
//
// Gasto: nada de escuchas en directo. Se sube 4 s después de un cambio, y las de otros se miran al
// abrirlas o, como mucho, cada 20 minutos con Onda a la vista.
import type { Firestore } from 'firebase/firestore';
import { getAccount } from './cloud';
import { favoritesStore, playlistsStore, playsStore, settingsStore } from './store';
import { trackKey, type Playlist, type PubInfo, type Track } from './types';
import { merge3 } from './merge3';
export { merge3 };
import { appHidden, onVisibility } from './visibility';

type FS = typeof import('firebase/firestore');

export const MAX_PUB_TRACKS = 2000;
const PULL_EVERY = 20 * 60_000;
const ON_OPEN = 3 * 60_000;

export interface RemoteList {
  id: string;
  owner: string;
  ownerName: string;
  name: string;
  cover: string;
  tracks: Track[];
  n: number;
  updatedAt: number;
  collab: boolean;
  editors: string[];
}

let ctx: { db: Firestore; fs: FS; uid: string } | null = null;
let stops: (() => void)[] = [];
const timers = new Map<string, number>();
const busy = new Set<string>();

const compact = (t: Track): Track => {
  const o: Track = { id: t.id, title: t.title, artist: t.artist, thumb: t.cover ? '' : t.thumb, durationMs: t.durationMs };
  if (t.dz) o.dz = t.dz;
  if (t.cover) o.cover = t.cover;
  if (t.artistId) o.artistId = t.artistId;
  if (t.album) o.album = t.album;
  if (t.albumId) o.albumId = t.albumId;
  if (t.addedAt) o.addedAt = t.addedAt;
  return o;
};

function toRemote(id: string, d: Record<string, unknown>): RemoteList {
  const tracks = Array.isArray(d.tracks) ? (d.tracks as Track[]) : [];
  return {
    id,
    owner: String(d.owner ?? ''),
    ownerName: String(d.ownerName ?? ''),
    name: String(d.name ?? 'Lista'),
    cover: String(d.cover ?? ''),
    tracks: tracks.map((t) => ({ ...t, thumb: t.thumb || t.cover || '' })),
    n: Number(d.n ?? tracks.length),
    updatedAt: Number(d.updatedAt ?? 0),
    collab: d.collab === true,
    editors: Array.isArray(d.editors) ? (d.editors as string[]) : [],
  };
}

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};
const sigOf = (p: Pick<Playlist, 'name' | 'cover' | 'tracks'> & { pub?: Pick<PubInfo, 'collab' | 'editors'> }) =>
  hash([p.name, p.cover?.length ?? 0, p.pub?.collab ? 1 : 0, (p.pub?.editors ?? []).join(','), ...p.tracks.map(trackKey)].join('|'));

const me = () => ctx?.uid ?? '';
export const isMine = (p: Playlist) => !p.pub || p.pub.owner === me();
/** ¿Puedes cambiar sus canciones? (las tuyas, y las compartidas en las que te dejaron editar) */
export const canEdit = (p: Playlist) => !p.pub || p.pub.owner === me() || (!!p.pub.collab && (p.pub.editors ?? []).includes(me()));

const patch = (id: string, f: (p: Playlist) => Playlist) => playlistsStore.set((ps) => ps.map((p) => (p.id === id ? f(p) : p)));
const myName = () => {
  const p = getAccount().profile;
  return (p?.name || (p?.username ? '@' + p.username : '')).slice(0, 40);
};

// ---------- subir ----------
async function push(localId: string) {
  const c = ctx;
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (!c || !p?.pub || !canEdit(p) || busy.has(localId)) return;
  const sig = sigOf(p);
  if (sig === p.pub.sig) return;
  busy.add(localId);
  const { db, fs, uid } = c;
  const ref = fs.doc(db, 'lists', p.pub.id);
  try {
    const owner = p.pub.owner === uid;
    let final = p.tracks;
    if (owner && !p.pub.collab) {
      // solo tú la cambias: se escribe sin leer antes
      await fs.setDoc(ref, {
        owner: uid,
        ownerName: myName(),
        name: p.name.slice(0, 80),
        cover: p.cover ?? '',
        tracks: p.tracks.slice(0, MAX_PUB_TRACKS).map(compact),
        n: p.tracks.length,
        updatedAt: Date.now(),
        collab: false,
        editors: [],
      });
    } else {
      final = await fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists() && !owner) throw new Error('gone');
        const remote = snap.exists() ? toRemote(snap.id, snap.data()) : null;
        const merged = remote ? merge3(remote.tracks, p.tracks, p.pub!.base).slice(0, MAX_PUB_TRACKS) : p.tracks.slice(0, MAX_PUB_TRACKS);
        const tracks = merged.map(compact);
        if (owner) {
          tx.set(ref, {
            owner: uid,
            ownerName: myName(),
            name: p.name.slice(0, 80),
            cover: p.cover ?? '',
            tracks,
            n: merged.length,
            updatedAt: Date.now(),
            collab: !!p.pub!.collab,
            editors: (p.pub!.editors ?? []).slice(0, 20),
            by: uid,
          });
        } else {
          tx.update(ref, { tracks, n: merged.length, updatedAt: Date.now(), by: uid });
        }
        return merged;
      });
    }
    const keys = final.map(trackKey);
    patch(localId, (x) => {
      const tracks = sameKeys(x.tracks, keys) ? x.tracks : final;
      const next = { ...x, tracks };
      return { ...next, pub: { ...x.pub!, base: keys, at: Date.now(), sig: sigOf(next), gone: false } };
    });
  } catch (e) {
    if ((e as Error).message === 'gone' || (e as { code?: string }).code === 'not-found') patch(localId, (x) => ({ ...x, pub: x.pub && { ...x.pub, gone: true } }));
  } finally {
    busy.delete(localId);
  }
}
const sameKeys = (a: Track[], keys: string[]) => a.length === keys.length && a.every((t, i) => trackKey(t) === keys[i]);

function schedule(localId: string) {
  window.clearTimeout(timers.get(localId));
  timers.set(
    localId,
    window.setTimeout(() => {
      timers.delete(localId);
      void push(localId);
    }, 4000),
  );
}

// ---------- traer ----------
async function pull(localId: string) {
  const c = ctx;
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (!c || !p?.pub || busy.has(localId)) return;
  // tus listas solo cambian desde fuera si son compartidas
  if (p.pub.owner === c.uid && !p.pub.collab) return;
  busy.add(localId);
  try {
    const snap = await c.fs.getDoc(c.fs.doc(c.db, 'lists', p.pub.id));
    if (!snap.exists()) {
      if (p.pub.owner !== c.uid) patch(localId, (x) => ({ ...x, pub: x.pub && { ...x.pub, gone: true, at: Date.now() } }));
      return;
    }
    const r = toRemote(snap.id, snap.data());
    const fresh = playlistsStore.get().find((x) => x.id === localId);
    if (!fresh?.pub) return;
    const writable = canEdit({ ...fresh, pub: { ...fresh.pub, collab: r.collab, editors: r.editors } });
    // si aquí hay cambios sin subir, se juntan; si no, manda la nube
    const pending = writable && fresh.pub.sig !== sigOf(fresh);
    const tracks = pending ? merge3(r.tracks, fresh.tracks, fresh.pub.base) : r.tracks;
    const keepLocal = (x: Track) => fresh.tracks.find((y) => trackKey(y) === trackKey(x)) ?? x;
    const next: Playlist = {
      ...fresh,
      name: fresh.pub.owner === c.uid ? fresh.name : r.name,
      cover: fresh.pub.owner === c.uid ? fresh.cover : r.cover || undefined,
      tracks: tracks.map(keepLocal),
    };
    const pub: PubInfo = { ...fresh.pub, ownerName: r.ownerName, collab: r.collab, editors: r.editors, base: r.tracks.map(trackKey), at: Date.now(), gone: false };
    pub.sig = pending ? fresh.pub.sig : sigOf({ ...next, pub });
    patch(localId, () => ({ ...next, pub }));
  } catch {
    /* sin conexión: se vuelve a probar en la siguiente vuelta */
  } finally {
    busy.delete(localId);
  }
}

/** Al abrir una lista: si es de otra persona (o compartida) y hace rato que no se mira, se trae. */
export function refreshPubIfStale(localId: string) {
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (p?.pub && Date.now() - (p.pub.at ?? 0) > ON_OPEN) void pull(localId);
}

async function round() {
  if (!ctx || appHidden()) return;
  for (const p of playlistsStore.get()) {
    if (!p.pub || p.pub.gone) continue;
    if (Date.now() - (p.pub.at ?? 0) > PULL_EVERY) await pull(p.id);
  }
}

/** Listas compartidas contigo que aún no están en tu biblioteca: se añaden solas. */
async function adoptShared() {
  const c = ctx;
  if (!c) return;
  try {
    const q = c.fs.query(c.fs.collection(c.db, 'lists'), c.fs.where('editors', 'array-contains', c.uid));
    const snap = await c.fs.getDocs(q);
    const have = new Set(playlistsStore.get().map((p) => p.pub?.id).filter(Boolean));
    const add: Playlist[] = [];
    for (const d of snap.docs) {
      if (have.has(d.id)) continue;
      const r = toRemote(d.id, d.data());
      add.push(localFromRemote(r));
    }
    if (add.length) playlistsStore.set((ps) => [...add, ...ps]);
  } catch {
    /* reglas antiguas o sin conexión */
  }
}

function localFromRemote(r: RemoteList): Playlist {
  const keys = r.tracks.map(trackKey);
  const p: Playlist = {
    id: crypto.randomUUID(),
    name: r.name,
    tracks: r.tracks,
    createdAt: Date.now(),
    cover: r.cover || undefined,
    pub: { id: r.id, owner: r.owner, ownerName: r.ownerName, collab: r.collab, editors: r.editors, base: keys, at: Date.now() },
  };
  p.pub!.sig = sigOf(p);
  return p;
}

// ---------- tus favoritos en tu perfil ----------
let favTimer = 0;
const FAV_SIG = 'onda.pubFavSig';
async function pushFavs() {
  const c = ctx;
  if (!c) return;
  const ref = c.fs.doc(c.db, 'lists', `fav_${c.uid}`);
  const on = !!settingsStore.get().publicFavs;
  const favs = favoritesStore.get();
  const sig = on ? hash(favs.map(trackKey).join('|') + myName()) : 'off';
  if (localStorage.getItem(FAV_SIG) === sig) return;
  try {
    if (on)
      await c.fs.setDoc(ref, {
        owner: c.uid,
        ownerName: myName(),
        name: 'Favoritos',
        cover: '',
        tracks: favs.slice(0, MAX_PUB_TRACKS).map(compact),
        n: favs.length,
        updatedAt: Date.now(),
        collab: false,
        editors: [],
      });
    else await c.fs.deleteDoc(ref);
    localStorage.setItem(FAV_SIG, sig);
  } catch {
    /* se reintenta en el próximo cambio */
  }
}
const scheduleFavs = () => {
  window.clearTimeout(favTimer);
  favTimer = window.setTimeout(() => void pushFavs(), 5000);
};

// ---------- artistas que más escuchas (para tu perfil) ----------
const TOP_AT = 'onda.topPushedAt';
export function topArtists(days = 30, max = 6): { name: string; id: number }[] {
  const since = Date.now() - days * 86_400_000;
  const count = new Map<string, { name: string; id: number; n: number }>();
  for (const p of playsStore.get()) {
    if (p.ts < since || !p.artistId) continue;
    const k = String(p.artistId);
    const e = count.get(k) ?? { name: p.artist.split(/,| & | feat\.? /i)[0].trim(), id: p.artistId, n: 0 };
    e.n++;
    count.set(k, e);
  }
  return [...count.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map(({ name, id }) => ({ name: name.slice(0, 60), id }));
}
async function pushTop() {
  const c = ctx;
  if (!c || Date.now() - Number(localStorage.getItem(TOP_AT) || 0) < 86_400_000) return;
  await playsStore.ready;
  try {
    await c.fs.setDoc(c.fs.doc(c.db, 'users', c.uid), { top: topArtists() }, { merge: true });
    localStorage.setItem(TOP_AT, String(Date.now()));
  } catch {
    /* reglas antiguas: se intenta mañana */
  }
}

// ---------- arranque ----------
export function startPublicLists(db: Firestore, fs: FS, uid: string) {
  stopPublicLists();
  ctx = { db, fs, uid };
  let last = new Map(playlistsStore.get().map((p) => [p.id, p] as const));
  // al entrar: lo que quedó sin subir, y lo pendiente
  for (const p of playlistsStore.get()) if (p.pub && canEdit(p) && p.pub.sig !== sigOf(p)) schedule(p.id);
  stops.push(
    playlistsStore.subscribe(() => {
      const now = playlistsStore.get();
      const ids = new Set(now.map((p) => p.id));
      for (const p of now) {
        if (last.get(p.id) === p || !p.pub || !canEdit(p)) continue;
        if (p.pub.sig !== sigOf(p)) schedule(p.id);
      }
      // una lista tuya pública que borras deja de ser pública
      // (si desaparecen muchas de golpe no es que las borres tú: no se toca nada)
      const gone = [...last].filter(([id, p]) => !ids.has(id) && p.pub?.owner === uid);
      if (gone.length <= 2) for (const [, p] of gone) void fs.deleteDoc(fs.doc(db, 'lists', p.pub!.id)).catch(() => {});
      last = new Map(now.map((p) => [p.id, p] as const));
    }),
  );
  stops.push(favoritesStore.subscribe(() => settingsStore.get().publicFavs && scheduleFavs()));
  let favOn = !!settingsStore.get().publicFavs;
  stops.push(
    settingsStore.subscribe(() => {
      const on = !!settingsStore.get().publicFavs;
      if (on !== favOn) {
        favOn = on;
        scheduleFavs();
      }
    }),
  );
  scheduleFavs();
  const first = window.setTimeout(() => {
    void adoptShared();
    void round();
    void pushTop();
  }, 8000);
  const iv = window.setInterval(() => void round(), 10 * 60_000);
  stops.push(() => {
    window.clearTimeout(first);
    window.clearInterval(iv);
  });
  stops.push(
    onVisibility(() => {
      if (!appHidden()) void round();
      // al esconder Onda, se sube ya lo pendiente
      else for (const id of [...timers.keys()]) {
        window.clearTimeout(timers.get(id));
        timers.delete(id);
        void push(id);
      }
    }),
  );
}

export function stopPublicLists() {
  stops.forEach((s) => s());
  stops = [];
  timers.forEach((t) => window.clearTimeout(t));
  timers.clear();
  window.clearTimeout(favTimer);
  ctx = null;
}

// ---------- acciones ----------
function need() {
  if (!ctx) throw new Error('Entra en tu cuenta para usar esto.');
  return ctx;
}

/** Hacer pública (o privada) una lista tuya. */
export async function setPublic(localId: string, on: boolean) {
  const c = need();
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (!p || !isMine(p)) return;
  if (on) {
    if (p.link) throw new Error('Las listas enlazadas con Spotify, Deezer o YouTube no se pueden hacer públicas: haz una copia primero.');
    patch(localId, (x) => ({ ...x, pub: { id: x.id, owner: c.uid, collab: false, editors: [] } }));
    await push(localId);
  } else {
    if (p.pub) await c.fs.deleteDoc(c.fs.doc(c.db, 'lists', p.pub.id)).catch(() => {});
    patch(localId, (x) => ({ ...x, pub: undefined }));
  }
}

/** Lista compartida: quién más puede añadir y quitar canciones (por uid). */
export async function setEditors(localId: string, editors: string[]) {
  const c = need();
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (!p || !isMine(p)) return;
  if (p.link) throw new Error('Las listas enlazadas no se pueden compartir para editar.');
  const list = [...new Set(editors)].filter((u) => u && u !== c.uid).slice(0, 20);
  patch(localId, (x) => ({ ...x, pub: { ...(x.pub ?? { id: x.id, owner: c.uid }), collab: list.length > 0, editors: list } }));
  await push(localId);
}

/** Dejar de editar una lista compartida de otra persona (y quitarla de tu biblioteca). */
export async function leaveShared(localId: string) {
  const c = need();
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (p?.pub && p.pub.owner !== c.uid && (p.pub.editors ?? []).includes(c.uid)) {
    await c.fs
      .updateDoc(c.fs.doc(c.db, 'lists', p.pub.id), { editors: c.fs.arrayRemove(c.uid) })
      .catch(() => {});
  }
  playlistsStore.set((ps) => ps.filter((x) => x.id !== localId));
}

/** Copia tuya, ya sin relación con la original. */
export function detachCopy(localId: string) {
  const p = playlistsStore.get().find((x) => x.id === localId);
  if (!p) return null;
  const copy: Playlist = { id: crypto.randomUUID(), name: p.pub && !isMine(p) ? p.name : `${p.name} (copia)`, tracks: p.tracks, createdAt: Date.now(), cover: p.cover, folder: p.folder };
  playlistsStore.set((ps) => [copy, ...ps]);
  return copy;
}

/** Una lista pública. Sin cuenta también se puede ver (va por la API web, sin cargar Firebase). */
export async function getList(id: string): Promise<RemoteList | null> {
  if (ctx) {
    const snap = await ctx.fs.getDoc(ctx.fs.doc(ctx.db, 'lists', id));
    return snap.exists() ? toRemote(snap.id, snap.data()) : null;
  }
  const env = import.meta.env;
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${env.VITE_FIREBASE_PROJECT_ID}/databases/(default)/documents/lists/${encodeURIComponent(id)}?key=${env.VITE_FIREBASE_API_KEY}`);
  if (r.status === 404 || r.status === 403) return null;
  if (!r.ok) throw new Error('No se pudo cargar la lista. Comprueba la conexión.');
  const doc = (await r.json()) as { fields?: Record<string, FsValue> };
  return toRemote(id, fromFields(doc.fields ?? {}));
}

type FsValue = { [k: string]: unknown };
function fromValue(v: FsValue): unknown {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return Date.parse(String(v.timestampValue));
  if ('arrayValue' in v) return ((v.arrayValue as { values?: FsValue[] }).values ?? []).map(fromValue);
  if ('mapValue' in v) return fromFields((v.mapValue as { fields?: Record<string, FsValue> }).fields ?? {});
  return null;
}
const fromFields = (f: Record<string, FsValue>) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, fromValue(v)])) as Record<string, unknown>;

export async function listsOf(uid: string): Promise<RemoteList[]> {
  const c = need();
  const snap = await c.fs.getDocs(c.fs.query(c.fs.collection(c.db, 'lists'), c.fs.where('owner', '==', uid)));
  return snap.docs
    .map((d) => toRemote(d.id, d.data()))
    .filter((r) => r.n > 0)
    .sort((a, b) => (a.id.startsWith('fav_') ? -1 : b.id.startsWith('fav_') ? 1 : b.updatedAt - a.updatedAt));
}

/** Guardar en tu biblioteca una lista de otra persona: se mantiene al día sola. */
export function saveRemote(r: RemoteList): Playlist {
  const had = playlistsStore.get().find((p) => p.pub?.id === r.id);
  if (had) return had;
  const p = localFromRemote(r);
  playlistsStore.set((ps) => [p, ...ps]);
  return p;
}

export const savedCopyOf = (remoteId: string) => playlistsStore.get().find((p) => p.pub?.id === remoteId) ?? null;
export const currentUid = () => ctx?.uid ?? '';
