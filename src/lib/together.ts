// Escuchar juntos: una sala con código. Quien la crea (anfitrión) manda qué suena, si está en
// pausa y por qué segundo va; los demás lo siguen en su aparato. Va por Firestore, como Onda Connect.
import type { Track } from './types';
import { cloudDb, friendly, getAccount } from './cloud';

export interface Room {
  id: string;
  host: string;
  hostName: string;
  track: Track | null;
  /** segundo de la canción (ms) cuando se mandó */
  pos: number;
  playing: boolean;
  members: Record<string, string>;
  updatedAt: number;
}
export interface Together {
  room: Room | null;
  role: 'host' | 'guest' | null;
  /** cuándo llegó el último aviso (para calcular por dónde va ahora) */
  receivedAt: number;
  error: string;
}

let state: Together = { room: null, role: null, receivedAt: 0, error: '' };
const listeners = new Set<() => void>();
const set = (p: Partial<Together>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
export const togetherStore = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

let unsub: (() => void) | null = null;
const myName = () => {
  const p = getAccount().profile;
  return p?.name || (p?.username ? `@${p.username}` : 'Alguien');
};
// sin letras que se confunden (0/O, 1/I/L)
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join('');
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
/** Firestore no acepta campos undefined */
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

async function watch(id: string, role: 'host' | 'guest') {
  const { db, fs, uid } = await cloudDb();
  unsub?.();
  unsub = fs.onSnapshot(
    fs.doc(db, 'rooms', id),
    (snap) => {
      if (!snap.exists()) {
        // el anfitrión cerró la sala
        stopWatching();
        set({ room: null, role: null, error: role === 'guest' ? 'La sala se ha cerrado.' : '' });
        return;
      }
      if (snap.metadata.hasPendingWrites && role === 'guest') return;
      const room = { id, ...(snap.data() as Omit<Room, 'id'>) };
      if (role === 'guest' && !room.members?.[uid]) {
        stopWatching();
        set({ room: null, role: null });
        return;
      }
      set({ room, role, receivedAt: Date.now(), error: '' });
    },
    () => set({ error: 'Se ha perdido la conexión con la sala.' }),
  );
}
function stopWatching() {
  unsub?.();
  unsub = null;
}

/** Una sala sin cambios en un día se da por abandonada (cualquiera la puede borrar). */
const STALE_MS = 24 * 3600_000;
/** Para la limpieza automática de Firestore (TTL): la sala se borra sola 2 días después del último cambio. */
const expireAt = (fs: typeof import('firebase/firestore')) => fs.Timestamp.fromMillis(Date.now() + 2 * 24 * 3600_000);

/** Crea una sala con lo que suena ahora. Devuelve el código. */
export async function createRoom(track: Track | null, pos: number, playing: boolean) {
  try {
    return await createRoomRaw(track, pos, playing);
  } catch (e) {
    throw friendly(e);
  }
}
async function createRoomRaw(track: Track | null, pos: number, playing: boolean) {
  const { db, fs, uid } = await cloudDb();
  await leaveRoom();
  // salas tuyas que se quedaron abiertas (se cerró la app sin salir): fuera
  try {
    const old = await fs.getDocs(fs.query(fs.collection(db, 'rooms'), fs.where('host', '==', uid)));
    await Promise.all(old.docs.map((d) => fs.deleteDoc(d.ref)));
  } catch {
    /* no pasa nada: caducan solas */
  }
  let id = newCode();
  for (let i = 0; i < 4 && (await fs.getDoc(fs.doc(db, 'rooms', id))).exists(); i++) id = newCode();
  const room: Omit<Room, 'id'> = { host: uid, hostName: myName(), track: track ? plain(track) : null, pos, playing, members: { [uid]: myName() }, updatedAt: Date.now() };
  await fs.setDoc(fs.doc(db, 'rooms', id), { ...room, expireAt: expireAt(fs) });
  set({ room: { id, ...room }, role: 'host', receivedAt: Date.now(), error: '' });
  await watch(id, 'host');
  return id;
}

export async function joinRoom(code: string) {
  try {
    await joinRoomRaw(code);
  } catch (e) {
    throw friendly(e);
  }
}
async function joinRoomRaw(code: string) {
  const id = normalizeCode(code);
  if (id.length !== 6) throw new Error('El código tiene 6 letras o números.');
  const { db, fs, uid } = await cloudDb();
  const ref = fs.doc(db, 'rooms', id);
  const snap = await fs.getDoc(ref);
  if (!snap.exists()) throw new Error('No hay ninguna sala con ese código.');
  if (Date.now() - Number(snap.data().updatedAt ?? 0) > STALE_MS) {
    // nadie la usa desde hace más de un día: se borra (las reglas lo dejan) y no se entra
    await fs.deleteDoc(ref).catch(() => {});
    throw new Error('Esa sala ya no existe: lleva más de un día sin usarse.');
  }
  await leaveRoom();
  await fs.updateDoc(ref, { [`members.${uid}`]: myName() });
  await watch(id, 'guest');
}

export async function leaveRoom() {
  const { room, role } = state;
  stopWatching();
  set({ room: null, role: null, error: '' });
  if (!room) return;
  try {
    const { db, fs, uid } = await cloudDb();
    const ref = fs.doc(db, 'rooms', room.id);
    if (role === 'host') await fs.deleteDoc(ref);
    else await fs.updateDoc(ref, { [`members.${uid}`]: fs.deleteField() });
  } catch {
    /* sin conexión: la sala caduca sola */
  }
}

/** El anfitrión cuenta qué suena y por dónde va. */
export async function hostUpdate(track: Track | null, pos: number, playing: boolean) {
  const { room, role } = state;
  if (!room || role !== 'host') return;
  try {
    const { db, fs } = await cloudDb();
    await fs.updateDoc(fs.doc(db, 'rooms', room.id), { track: track ? plain(track) : null, pos: Math.round(pos), playing, updatedAt: Date.now(), expireAt: expireAt(fs) });
  } catch {
    set({ error: 'No se ha podido avisar a la sala.' });
  }
}

/** Por dónde debería ir la canción ahora mismo (para los invitados). */
export function expectedPos() {
  const { room, receivedAt } = state;
  if (!room) return 0;
  // ~0,3 s es lo que tarda de media en llegar el aviso
  return room.pos + (room.playing ? Date.now() - receivedAt + 300 : 0);
}
