// Tu biblioteca en tu cuenta: favoritos, listas, historial, artistas y álbumes guardados y ajustes
// se guardan en Firestore y se mantienen iguales en todos los aparatos donde entres.
//
//   users/{uid}/library/{parte}      { at, device, n }       cabecera de cada parte
//   users/{uid}/library/{parte}~{i}  { data }                trozos del JSON (Firestore admite 1 MB por documento)
//
// Reglas al juntar:
// - Si en este aparato no has cambiado nada desde la última vez, manda lo de la cuenta.
// - Si has cambiado cosas aquí y también en otro aparato, se juntan (no se pierde ninguna canción).
// - El historial de escuchas siempre se junta.
import { pinsStore } from './youtube';
import type { Firestore, Unsubscribe } from 'firebase/firestore';
import { favoritesStore, playlistsStore, playsStore, savedAlbumsStore, savedArtistsStore, settingsStore } from './store';
import { trackKey, type Play, type Playlist, type Settings, type Track } from './types';
import { appHidden, onVisibility } from './visibility';

type FS = typeof import('firebase/firestore');
type Part = 'favorites' | 'playlists' | 'plays' | 'artists' | 'albums' | 'settings' | 'prefs' | 'pins';

interface Store<T> {
  get(): T;
  set(v: T): void;
  subscribe(l: () => void): () => void;
}

const CHUNK = 700_000;
const MAX_PLAYS_UP = 5000;
const PREF_KEYS = ['onda.shuffle', 'onda.repeat', 'onda.volume', 'onda.panel', 'onda.libSort', 'onda.libView', 'onda.session', 'onda.listSort'];

export const DEVICE = (() => {
  let d = localStorage.getItem('onda.device');
  if (!d) {
    d = Math.random().toString(36).slice(2, 10);
    localStorage.setItem('onda.device', d);
  }
  return d;
})();

interface Meta {
  uid: string;
  parts: Partial<Record<Part, { synced: number; changed: number }>>;
}
function readMeta(): Meta {
  try {
    return JSON.parse(localStorage.getItem('onda.sync') || 'null') ?? { uid: '', parts: {} };
  } catch {
    return { uid: '', parts: {} };
  }
}
let meta = readMeta();
const saveMeta = () => localStorage.setItem('onda.sync', JSON.stringify(meta));

// ---------- cómo se junta cada parte ----------
function unionBy<T>(first: T[], second: T[], key: (x: T) => string): T[] {
  const seen = new Set(first.map(key));
  return [...first, ...second.filter((x) => !seen.has(key(x)))];
}
const prefsStore: Store<Record<string, string>> = {
  get: () => Object.fromEntries(PREF_KEYS.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v != null)) as Record<string, string>,
  set: (v) => Object.entries(v).forEach(([k, x]) => PREF_KEYS.includes(k) && localStorage.setItem(k, String(x))),
  subscribe: () => () => {},
};

interface Def<T> {
  store: Store<T>;
  /** remoto + local en caso de cambios en los dos lados */
  merge(remote: T, local: T): T;
  /** lo que se sube (p. ej. el historial recortado) */
  up?(v: T): unknown;
  /** siempre juntar, aunque aquí no haya cambios */
  alwaysMerge?: boolean;
  empty(v: T): boolean;
}
const playKey = (p: Play) => `${p.ts}|${p.id}`;
const DEFS: Record<Part, Def<any>> = {
  favorites: {
    store: favoritesStore,
    merge: (r: Track[], l: Track[]) => unionBy(r, l, trackKey),
    empty: (v: Track[]) => !v.length,
  } satisfies Def<Track[]>,
  playlists: {
    store: playlistsStore,
    merge: (r: Playlist[], l: Playlist[]) => {
      const local = new Map(l.map((p) => [p.id, p]));
      const out = r.map((p) => {
        const mine = local.get(p.id);
        if (!mine) return p;
        // listas enlazadas: manda la que se actualizó con la original más tarde
        if (p.link || mine.link) return (mine.link?.syncedAt ?? 0) > (p.link?.syncedAt ?? 0) ? mine : p;
        return { ...p, tracks: unionBy(p.tracks, mine.tracks, trackKey) };
      });
      return unionBy(out, l, (p) => p.id);
    },
    empty: (v: Playlist[]) => !v.length,
  } satisfies Def<Playlist[]>,
  plays: {
    store: playsStore,
    merge: (r: Play[], l: Play[]) => unionBy(l, r, playKey).sort((a, b) => a.ts - b.ts),
    up: (v: Play[]) => v.slice(-MAX_PLAYS_UP).map(({ thumb: _t, cover: _c, ...p }) => ({ ...p, thumb: '' })),
    alwaysMerge: true,
    empty: (v: Play[]) => !v.length,
  } satisfies Def<Play[]>,
  artists: {
    store: savedArtistsStore,
    merge: (r: { id: number }[], l: { id: number }[]) => unionBy(r, l, (a) => String(a.id)),
    empty: (v: unknown[]) => !v.length,
  },
  albums: {
    store: savedAlbumsStore,
    merge: (r: { id: number }[], l: { id: number }[]) => unionBy(r, l, (a) => String(a.id)),
    empty: (v: unknown[]) => !v.length,
  },
  settings: {
    store: settingsStore,
    merge: (r: Settings, l: Settings) => ({ ...r, ...l }),
    empty: () => false,
  } satisfies Def<Settings>,
  prefs: {
    store: prefsStore,
    merge: (r: Record<string, string>, l: Record<string, string>) => ({ ...r, ...l }),
    empty: (v: Record<string, string>) => !Object.keys(v).length,
  } satisfies Def<Record<string, string>>,
  // versiones elegidas con «Cambiar versión»: las mismas en el PC y en el móvil
  pins: {
    store: pinsStore,
    merge: (r: Record<string, string>, l: Record<string, string>) => ({ ...r, ...l }),
    empty: (v: Record<string, string>) => !Object.keys(v).length,
  } satisfies Def<Record<string, string>>,
};
const PARTS = Object.keys(DEFS) as Part[];

// ---------- estado ----------
let applying = false;
let stops: (() => void)[] = [];
const timers = new Map<Part, number>();
let ctx: { db: Firestore; fs: FS; uid: string } | null = null;

export type SyncStatus = 'off' | 'syncing' | 'ok' | 'error';
let status: SyncStatus = 'off';
const statusListeners = new Set<() => void>();
const setStatus = (s: SyncStatus) => {
  status = s;
  statusListeners.forEach((l) => l());
};
export const syncStatus = {
  get: () => status,
  subscribe: (l: () => void) => {
    statusListeners.add(l);
    return () => void statusListeners.delete(l);
  },
};

function apply<T>(part: Part, v: T) {
  applying = true;
  try {
    DEFS[part].store.set(v);
    if (part === 'prefs') {
      localStorage.setItem('onda.sync.prefs', JSON.stringify(prefsStore.get()));
      // el reproductor recoge aleatorio, repetir y la última canción
      window.dispatchEvent(new Event('onda:prefs-remote'));
    }
  } finally {
    applying = false;
  }
}

async function upload(part: Part) {
  if (!ctx) return;
  const { db, fs, uid } = ctx;
  const def = DEFS[part];
  const value = def.store.get();
  const json = JSON.stringify(def.up ? def.up(value) : value);
  const chunks: string[] = [];
  for (let i = 0; i < json.length; i += CHUNK) chunks.push(json.slice(i, i + CHUNK));
  if (chunks.length > 12) {
    console.warn(`Onda: "${part}" es demasiado grande para guardarlo en la cuenta.`);
    return;
  }
  const at = Date.now();
  setStatus('syncing');
  try {
    const batch = fs.writeBatch(db);
    chunks.forEach((data, i) => batch.set(fs.doc(db, 'users', uid, 'library', `${part}~${i}`), { data }));
    batch.set(fs.doc(db, 'users', uid, 'library', part), { at, device: DEVICE, n: chunks.length });
    await batch.commit();
    meta.parts[part] = { synced: at, changed: Math.min(meta.parts[part]?.changed ?? 0, at) };
    saveMeta();
    setStatus('ok');
  } catch (e) {
    console.warn('Onda: no se pudo guardar en la cuenta', e);
    setStatus('error');
  }
}

/**
 * El historial de escuchas es grande (hasta ~700 KB) y cambia cada vez que suena algo: se sube
 * como mucho cada 30 minutos (sin reiniciar la espera) y al salir de la app. Lo demás, a los 2,5 s.
 */
const PLAYS_EVERY = 30 * 60_000; // y al esconder o cerrar la app: así gasta muchos menos datos
function scheduleUpload(part: Part, ms = 2500) {
  if (part === 'plays') {
    if (timers.has(part)) return;
    ms = PLAYS_EVERY;
  } else clearTimeout(timers.get(part));
  timers.set(
    part,
    window.setTimeout(() => {
      timers.delete(part);
      void upload(part);
    }, ms),
  );
}
/** Sube ya lo que esté esperando (al salir o esconder la app). */
function flushPending() {
  for (const [part, t] of timers) {
    clearTimeout(t);
    void upload(part);
  }
  timers.clear();
}

async function readRemote(part: Part, n: number): Promise<unknown> {
  const { db, fs, uid } = ctx!;
  const docs = await Promise.all(Array.from({ length: n }, (_, i) => fs.getDoc(fs.doc(db, 'users', uid, 'library', `${part}~${i}`))));
  return JSON.parse(docs.map((d) => String(d.data()?.data ?? '')).join(''));
}

async function onRemote(part: Part, head: { at: number; device: string; n: number } | null) {
  const def = DEFS[part];
  const m = meta.parts[part] ?? { synced: 0, changed: 0 };
  const local = def.store.get();
  if (!head) {
    // La cuenta aún no tiene esta parte: se sube la de este aparato
    if (!def.empty(local)) await upload(part);
    return;
  }
  if (head.at <= m.synced) return; // ya lo tenemos (o lo subimos nosotros)
  let remote: unknown;
  try {
    remote = await readRemote(part, head.n);
  } catch (e) {
    console.warn('Onda: no se pudo leer la cuenta', e);
    setStatus('error');
    return;
  }
  const changedHere = m.changed > m.synced || !m.synced;
  // Ajustes que nunca has tocado en este aparato (p. ej. recién instalado): mandan los de la cuenta
  const untouchedPrefs = (part === 'settings' || part === 'prefs') && m.changed <= 1;
  if (!untouchedPrefs && (def.alwaysMerge || (changedHere && !def.empty(local)))) {
    const merged = def.merge(remote, local);
    apply(part, merged);
    meta.parts[part] = { synced: head.at, changed: m.changed };
    saveMeta();
    if (JSON.stringify(def.up ? def.up(merged) : merged) !== JSON.stringify(remote)) scheduleUpload(part, 500);
  } else {
    apply(part, remote);
    meta.parts[part] = { synced: head.at, changed: 0 };
    saveMeta();
  }
  setStatus('ok');
}

/** Empieza a sincronizar la biblioteca con la cuenta (al entrar). */
export function startSync(db: Firestore, fs: FS, uid: string) {
  stopSync();
  ctx = { db, fs, uid };
  // el historial se lee del disco sin esperar: no se junta con la cuenta hasta tenerlo (o se perdería)
  if (!playsStore.isLoaded()) {
    const me = ctx;
    void playsStore.ready.then(() => ctx === me && startSync(db, fs, uid));
    return;
  }
  if (meta.uid !== uid) {
    // Otra cuenta (o la primera vez): lo de este aparato se junta con lo de la cuenta
    meta = { uid, parts: Object.fromEntries(PARTS.map((p) => [p, { synced: 0, changed: 1 }])) };
    saveMeta();
  }
  setStatus('syncing');
  for (const part of PARTS) {
    const def = DEFS[part];
    stops.push(
      def.store.subscribe(() => {
        if (applying) return;
        meta.parts[part] = { synced: meta.parts[part]?.synced ?? 0, changed: Date.now() };
        saveMeta();
        scheduleUpload(part);
      }),
    );
    const unsub: Unsubscribe = fs.onSnapshot(
      fs.doc(db, 'users', uid, 'library', part),
      (snap) => void onRemote(part, snap.exists() ? (snap.data() as { at: number; device: string; n: number }) : null),
      (e) => {
        console.warn('Onda: sincronización', e);
        setStatus('error');
      },
    );
    stops.push(unsub);
  }
  // Las preferencias sueltas (volumen, aleatorio…) se suben al cerrar o esconder la app
  const flushPrefs = () => {
    if (JSON.stringify(prefsStore.get()) === localStorage.getItem('onda.sync.prefs')) return;
    localStorage.setItem('onda.sync.prefs', JSON.stringify(prefsStore.get()));
    meta.parts.prefs = { synced: meta.parts.prefs?.synced ?? 0, changed: Date.now() };
    saveMeta();
    void upload('prefs');
  };
  const onVis = () => {
    if (!appHidden()) return;
    flushPrefs();
    flushPending();
  };
  const offVis = onVisibility(onVis);
  window.addEventListener('pagehide', flushPending);
  // Al cambiar aleatorio o repetir se guarda enseguida
  let prefTimer = 0;
  const onPrefs = () => {
    clearTimeout(prefTimer);
    prefTimer = window.setTimeout(flushPrefs, 2000);
  };
  window.addEventListener('onda:prefs', onPrefs);
  stops.push(() => {
    clearTimeout(prefTimer);
    window.removeEventListener('onda:prefs', onPrefs);
  });
  // con Onda escondida no se mira (al esconderla ya se guardó todo)
  const iv = window.setInterval(() => !appHidden() && flushPrefs(), 60_000);
  stops.push(() => {
    offVis();
    window.removeEventListener('pagehide', flushPending);
    window.clearInterval(iv);
  });
}

/** Deja de sincronizar (al cerrar sesión). Lo que hay en el aparato se queda. */
export function stopSync() {
  // Antes de parar, sube lo pendiente
  flushPending();
  stops.forEach((s) => s());
  stops = [];
  ctx = null;
  setStatus('off');
}

/** Borra la copia de la cuenta (al borrar la cuenta). */
export async function deleteRemoteLibrary(db: Firestore, fs: FS, uid: string) {
  const snap = await fs.getDocs(fs.collection(db, 'users', uid, 'library'));
  await Promise.all(snap.docs.map((d) => fs.deleteDoc(d.ref)));
}
