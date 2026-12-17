// Onda Connect: con la misma cuenta, ver y controlar desde un aparato lo que suena en otro
// (por ejemplo, el móvil como mando del PC), y pasar la música de uno a otro.
//
// Firestore (privado, solo tu cuenta):
//   users/{uid}/devices/{id}   cada aparato: nombre, qué suena, si suena, segundo, volumen…
//   users/{uid}/commands/{id}  la última orden para ese aparato { n, cmd, arg, from, at }
import { useSyncExternalStore } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { Track } from './types';
import { isAndroid, isDesktopApp, isIOS, isMobile } from './device';
import { appHidden, onVisibility } from './visibility';

type FS = typeof import('firebase/firestore');

export const DEVICE_ID = (() => {
  let d = localStorage.getItem('onda.device');
  if (!d) {
    d = Math.random().toString(36).slice(2, 10);
    localStorage.setItem('onda.device', d);
  }
  return d;
})();

export const DEVICE_NAME = isDesktopApp ? 'Ordenador' : isIOS ? 'iPhone' : isAndroid ? 'Móvil' : isMobile ? 'Móvil (navegador)' : 'Navegador';
export const DEVICE_KIND: 'pc' | 'movil' = isMobile ? 'movil' : 'pc';

/** Un aparato de tu cuenta, tal y como lo ven los demás. */
export interface RemoteDevice {
  id: string;
  name: string;
  kind: 'pc' | 'movil';
  /** última vez que dio señales (ms) */
  seen: number;
  track: Pick<Track, 'id' | 'title' | 'artist' | 'cover' | 'thumb' | 'durationMs' | 'dz' | 'album' | 'artistId' | 'albumId'> | null;
  playing: boolean;
  /** segundo de la canción en el momento `at` */
  pos: number;
  at: number;
  volume: number;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
}

export type Command =
  | { cmd: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'shuffle' | 'repeat' }
  | { cmd: 'seek'; arg: number }
  | { cmd: 'volume'; arg: number }
  /** pon esta cola (pasar la música a este aparato) */
  | { cmd: 'take'; arg: { queue: Track[]; index: number; pos: number; source: string; play: boolean } }
  /** pásale tu música al aparato arg (o, si no hay, a quien lo pide) y párate */
  | { cmd: 'handoff'; arg?: string | null };

/** Lo que hace cada aparato con las órdenes que le llegan (lo pone App con su reproductor). */
export interface LocalSide {
  run(c: Command, from: string): void;
}

// ---------------- estado para React ----------------
interface ConnectState {
  on: boolean;
  /** los otros aparatos de tu cuenta que están encendidos */
  devices: RemoteDevice[];
  /** aparato que se está controlando desde aquí (null = este) */
  target: string | null;
}
let st: ConnectState = { on: false, devices: [], target: null };
const subs = new Set<() => void>();
function set(p: Partial<ConnectState>) {
  st = { ...st, ...p };
  subs.forEach((l) => l());
}
export const connect = {
  get: () => st,
  subscribe(l: () => void) {
    subs.add(l);
    return () => void subs.delete(l);
  },
};
export const useConnect = () => useSyncExternalStore(connect.subscribe, connect.get);

/** Se considera encendido si ha dado señales en los últimos 3 minutos. */
const ONLINE_MS = 4.5 * 60 * 1000;
const HEARTBEAT_MS = 60 * 1000;

let ctx: { db: Firestore; fs: FS; uid: string } | null = null;
let stops: (() => void)[] = [];
let local: LocalSide | null = null;
let lastReport = '';
let pending: Omit<RemoteDevice, 'id' | 'seen'> | null = null;
let seq = Date.now();

export function setLocalSide(l: LocalSide | null) {
  local = l;
}

/**
 * Lo que suena aquí. Se sube solo si cambia algo que importe (canción, pausa, volumen…) o si se
 * ha saltado a otro punto (force); el segundo a segundo lo calcula el otro aparato.
 */
export function reportLocal(s: Omit<RemoteDevice, 'id' | 'seen' | 'name' | 'kind'>, force = false) {
  pending = { ...s, name: DEVICE_NAME, kind: DEVICE_KIND };
  const key = JSON.stringify([s.track?.id, s.track?.title, s.playing, s.volume, s.shuffle, s.repeat]);
  if (key === lastReport && !force) return;
  lastReport = key;
  void writeDevice();
}

async function writeDevice() {
  if (!ctx || !pending) return;
  const { db, fs, uid } = ctx;
  try {
    await fs.setDoc(fs.doc(db, 'users', uid, 'devices', DEVICE_ID), { ...pending, seen: Date.now() });
  } catch (e) {
    console.warn('Onda Connect', e);
  }
}

/** Manda una orden a otro aparato de tu cuenta. */
export async function send(to: string, c: Command) {
  if (!ctx) return;
  const { db, fs, uid } = ctx;
  seq = Math.max(seq + 1, Date.now());
  try {
    await fs.setDoc(fs.doc(db, 'users', uid, 'commands', to), { ...c, arg: 'arg' in c ? c.arg : null, n: seq, from: DEVICE_ID, at: Date.now() });
  } catch (e) {
    console.warn('Onda Connect', e);
  }
}

export function setTarget(id: string | null) {
  set({ target: id });
}

/** Al entrar en la cuenta. */
export function startRemote(db: Firestore, fs: FS, uid: string) {
  stopRemote();
  ctx = { db, fs, uid };
  set({ on: true });
  lastReport = '';
  void writeDevice();

  // Los otros aparatos (solo con la app a la vista: en segundo plano no hace falta la lista)
  let unsubDevices: (() => void) | null = null;
  const watchDevices = () => {
    if (unsubDevices) return;
    unsubDevices = fs.onSnapshot(
      fs.collection(db, 'users', uid, 'devices'),
      (snap) => {
        const now = Date.now();
        const list = snap.docs
          .map((d) => ({ ...(d.data() as Omit<RemoteDevice, 'id'>), id: d.id }))
          .filter((d) => d.id !== DEVICE_ID && now - d.seen < ONLINE_MS)
          .sort((a, b) => Number(b.playing) - Number(a.playing) || b.seen - a.seen);
        set({ devices: list, target: st.target && list.some((d) => d.id === st.target) ? st.target : null });
      },
      (e) => console.warn('Onda Connect', e),
    );
  };
  const syncDevicesWatch = () => {
    if (!appHidden()) return watchDevices();
    unsubDevices?.();
    unsubDevices = null;
  };
  syncDevicesWatch();
  const offDevices = onVisibility(syncDevicesWatch);
  stops.push(() => {
    offDevices();
    unsubDevices?.();
    unsubDevices = null;
  });

  // Órdenes para este aparato
  let lastN = -1;
  stops.push(
    fs.onSnapshot(
      fs.doc(db, 'users', uid, 'commands', DEVICE_ID),
      (snap) => {
        const d = snap.data() as (Command & { n: number; from: string; at: number; arg: unknown }) | undefined;
        if (!d) return void (lastN = 0);
        if (lastN === -1) {
          // la primera lectura trae la última orden, que puede ser antigua: solo vale si es reciente
          lastN = d.n;
          if (Date.now() - d.at > 15_000) return;
        } else {
          if (d.n <= lastN) return;
          lastN = d.n;
          if (Date.now() - d.at > 60_000) return; // orden caducada
        }
        local?.run(d as Command, d.from);
      },
      (e) => console.warn('Onda Connect', e),
    ),
  );

  // Señal de vida cada minuto (y al volver a la app) para salir como encendido. En segundo plano
  // solo si está sonando: así se puede seguir mandando música al móvil bloqueado desde el PC.
  // con la app escondida (móvil bloqueado) basta cada 3 minutos: el móvil se despierta menos
  let beats = 0;
  const iv = window.setInterval(() => {
    beats++;
    if (!appHidden()) return void writeDevice();
    if (pending?.playing && beats % 3 === 0) void writeDevice();
  }, HEARTBEAT_MS);
  const onVis = () => !appHidden() && void writeDevice();
  const offVis = onVisibility(onVis);
  stops.push(() => {
    window.clearInterval(iv);
    offVis();
  });
  // Al cerrar: se marca como apagado
  const onHide = () => {
    if (!ctx) return;
    const { db: d, fs: f, uid: u } = ctx;
    void f.setDoc(f.doc(d, 'users', u, 'devices', DEVICE_ID), { ...(pending ?? {}), playing: false, seen: 0 }).catch(() => {});
  };
  window.addEventListener('beforeunload', onHide);
  stops.push(() => window.removeEventListener('beforeunload', onHide));
}

export function stopRemote() {
  stops.forEach((s) => s());
  stops = [];
  ctx = null;
  set({ on: false, devices: [], target: null });
}

/** Al borrar la cuenta. */
export async function deleteRemoteDevices(db: Firestore, fs: FS, uid: string) {
  for (const col of ['devices', 'commands']) {
    const snap = await fs.getDocs(fs.collection(db, 'users', uid, col));
    await Promise.all(snap.docs.map((d) => fs.deleteDoc(d.ref)));
  }
}
