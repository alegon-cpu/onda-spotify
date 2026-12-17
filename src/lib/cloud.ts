// Cuenta, perfil y amigos con Firebase (Authentication + Firestore).
// Firebase se carga solo cuando hace falta, para que la app arranque igual de rápido.
//
// Datos en Firestore:
//   users/{uid}                  perfil público: nombre, @usuario, foto, bio, lo que suena ahora
//   users/{uid}/following/{uid2} a quién sigue (tus amigos)
//   usernames/{usuario}          { uid } para que cada @usuario sea único y se pueda buscar
//   users/{uid}/library/...      tu biblioteca y ajustes (privado, ver sync.ts)
//   users/{uid}/devices|commands tus aparatos y sus órdenes (privado, ver remote.ts)
import { useSyncExternalStore } from 'react';
import type { Auth, User } from 'firebase/auth';
import { appHidden } from './visibility';
import type { Firestore, Unsubscribe } from 'firebase/firestore';

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || (env.VITE_FIREBASE_PROJECT_ID ? `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com` : undefined),
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

/** true si el proyecto de Firebase está configurado (.env / Vercel). */
export const cloudEnabled = Boolean(config.apiKey && config.projectId);

export interface NowPlaying {
  title: string;
  artist: string;
  cover: string;
  at: number;
}

export interface Profile {
  uid: string;
  username: string;
  name: string;
  photo: string;
  bio: string;
  /** compartir lo que escucho con quien me sigue */
  share: boolean;
  nowPlaying: NowPlaying | null;
  createdAt: number;
  /** artistas que más escucha (últimos 30 días) */
  top: { name: string; id: number }[];
}

export interface Account {
  status: 'off' | 'loading' | 'out' | 'in';
  user: { uid: string; email: string; verified: boolean } | null;
  profile: Profile | null;
}

// ---------------- estado para React ----------------
/**
 * ¿Hay sesión abierta en este aparato? Firebase pesa ~700 KB: si nunca has entrado en tu cuenta aquí,
 * no se descarga hasta que vas a entrar (Amigos, Ajustes → Cuenta, una sala…).
 */
const SIGNED = 'onda.signedIn';
if (localStorage.getItem(SIGNED) == null) {
  // versiones anteriores no guardaban esto: si ya sincronizaba con una cuenta, había sesión
  let had = false;
  try {
    had = !!JSON.parse(localStorage.getItem('onda.sync') || 'null')?.uid;
  } catch {}
  localStorage.setItem(SIGNED, had ? '1' : '0');
}
const maybeSignedIn = () => localStorage.getItem(SIGNED) === '1';

let account: Account = { status: !cloudEnabled ? 'off' : maybeSignedIn() ? 'loading' : 'out', user: null, profile: null };
const listeners = new Set<() => void>();
function setAccount(p: Partial<Account>) {
  account = { ...account, ...p };
  listeners.forEach((l) => l());
}
export const useAccount = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      bootSoon();
      return () => listeners.delete(l);
    },
    () => account,
  );
export const getAccount = () => account;

// ---------------- carga de Firebase ----------------
type Mods = {
  auth: typeof import('firebase/auth');
  fs: typeof import('firebase/firestore');
};
let svc: Promise<{ auth: Auth; db: Firestore; m: Mods }> | null = null;

function load() {
  if (!cloudEnabled) return Promise.reject(new Error('Las cuentas no están configuradas.'));
  svc ??= (async () => {
    const [{ initializeApp }, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
    const app = initializeApp(config);
    const a = auth.getAuth(app);
    a.languageCode = 'es';
    const db = fs.getFirestore(app);
    if (env.VITE_FIREBASE_EMULATOR === '1') {
      auth.connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
      fs.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    return { auth: a, db, m: { auth, fs } };
  })();
  return svc;
}

/**
 * Firebase pesa ~700 KB: se carga cuando la app ya está pintada y libre (o a los 2,5 s), para que
 * Onda se abra antes en el móvil. Si algo lo necesita antes (entrar, sincronizar…), se carga ya.
 */
let bootTimer = 0;
function bootSoon() {
  if (booted || bootTimer || !maybeSignedIn()) return;
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  bootTimer = ric ? ric(() => void boot(), { timeout: 2500 }) : window.setTimeout(() => void boot(), 1200);
}

let booted = false;
let profileUnsub: Unsubscribe | null = null;
async function boot() {
  if (booted || !cloudEnabled) return;
  booted = true;
  const { auth, db, m } = await load();
  m.auth.onAuthStateChanged(auth, (u: User | null) => {
    profileUnsub?.();
    profileUnsub = null;
    if (!u) {
      void import('./sync').then((s) => s.stopSync());
      void import('./remote').then((r) => r.stopRemote());
      void import('./publicLists').then((x) => x.stopPublicLists());
      void import('./youtube').then((y) => y.setCommunity(null));
      stopFollowers();
      localStorage.setItem(SIGNED, '0');
      return setAccount({ status: 'out', user: null, profile: null });
    }
    localStorage.setItem(SIGNED, '1');
    void import('./sync').then((s) => s.startSync(db, m.fs, u.uid));
    void import('./publicLists').then((x) => x.startPublicLists(db, m.fs, u.uid));
    void import('./remote').then((r) => r.startRemote(db, m.fs, u.uid));
    startFollowers(db, m.fs, u.uid);
    void import('./youtube').then((y) =>
      y.setCommunity({
        get: async (k) => {
          const snap = await m.fs.getDoc(m.fs.doc(db, 'picks', k));
          return snap.exists() ? (snap.data() as Record<string, string>) : null;
        },
        vote: (k, id) => void m.fs.setDoc(m.fs.doc(db, 'picks', k), { [u.uid]: id }, { merge: true }).catch(() => {}),
      }),
    );
    setAccount({ status: 'in', user: { uid: u.uid, email: u.email ?? '', verified: u.emailVerified }, profile: account.profile?.uid === u.uid ? account.profile : null });
    profileUnsub = m.fs.onSnapshot(m.fs.doc(db, 'users', u.uid), (snap) => {
      setAccount({ profile: snap.exists() ? toProfile(u.uid, snap.data()) : null });
    });
  });
}

function toProfile(uid: string, d: Record<string, unknown>): Profile {
  return {
    uid,
    username: String(d.username ?? ''),
    name: String(d.name ?? ''),
    photo: String(d.photo ?? ''),
    bio: String(d.bio ?? ''),
    share: d.share !== false,
    nowPlaying: (d.nowPlaying as NowPlaying | null) ?? null,
    createdAt: Number(d.createdAt ?? 0),
    top: Array.isArray(d.top) ? (d.top as { name: string; id: number }[]).slice(0, 10) : [],
  };
}

// ---------------- errores en español ----------------
const MESSAGES: Record<string, string> = {
  'auth/invalid-email': 'Ese correo no es válido.',
  'auth/missing-password': 'Escribe la contraseña.',
  'auth/weak-password': 'La contraseña tiene que tener al menos 6 caracteres.',
  'auth/email-already-in-use': 'Ya hay una cuenta con ese correo. Entra con él.',
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/wrong-password': 'Correo o contraseña incorrectos.',
  'auth/user-not-found': 'No hay ninguna cuenta con ese correo.',
  'auth/too-many-requests': 'Demasiados intentos. Espera un poco y vuelve a probar.',
  'auth/network-request-failed': 'Sin conexión. Comprueba internet y vuelve a probar.',
  'auth/requires-recent-login': 'Por seguridad, cierra sesión, vuelve a entrar y repite la acción.',
  'permission-denied': 'Firebase no da permiso para esto: faltan las reglas nuevas de Onda en Firebase (Firestore → Reglas).',
};
export function friendly(e: unknown): Error {
  const code = (e as { code?: string })?.code ?? '';
  return new Error(MESSAGES[code] ?? (e as Error)?.message ?? 'Algo ha fallado.');
}
async function run<T>(fn: (s: Awaited<ReturnType<typeof load>>) => Promise<T>): Promise<T> {
  void boot();
  try {
    return await fn(await load());
  } catch (e) {
    throw friendly(e);
  }
}

/** Firestore y tu usuario, para otras partes de Onda (p. ej. Escuchar juntos). */
export const cloudDb = () =>
  run(async ({ auth, db, m }) => {
    const u = auth.currentUser;
    if (!u) throw new Error('Entra en tu cuenta para usar esto.');
    return { db, fs: m.fs, uid: u.uid };
  });

// ---------------- usuario (@) ----------------
export const normalizeUsername = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/^@/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
export function usernameProblem(u: string) {
  if (u.length < 3) return 'El usuario tiene que tener al menos 3 caracteres.';
  if (u.length > 20) return 'El usuario puede tener como mucho 20 caracteres.';
  if (!/^[a-z0-9_.]+$/.test(u)) return 'Usa solo letras, números, puntos y guiones bajos.';
  return '';
}

async function claimUsername(uid: string, wanted: string, previous: string) {
  const u = normalizeUsername(wanted);
  const problem = usernameProblem(u);
  if (problem) throw new Error(problem);
  if (u === previous) return u;
  await run(async ({ db, m }) => {
    await m.fs.runTransaction(db, async (tx) => {
      const ref = m.fs.doc(db, 'usernames', u);
      const snap = await tx.get(ref);
      if (snap.exists() && snap.data().uid !== uid) throw new Error(`@${u} ya está cogido. Prueba otro.`);
      tx.set(ref, { uid });
      if (previous) tx.delete(m.fs.doc(db, 'usernames', previous));
      tx.set(m.fs.doc(db, 'users', uid), { username: u }, { merge: true });
    });
  });
  return u;
}

// ---------------- cuenta ----------------
export async function signUp(email: string, password: string, name: string, username: string) {
  const u = normalizeUsername(username);
  const problem = usernameProblem(u);
  if (problem) throw new Error(problem);
  const cred = await run(({ auth, m }) => m.auth.createUserWithEmailAndPassword(auth, email.trim(), password));
  const uid = cred.user.uid;
  try {
    await claimUsername(uid, u, '');
  } catch (e) {
    // El @ estaba cogido: la cuenta queda creada con un @ provisional que se puede cambiar en el perfil.
    await claimUsername(uid, `${u.slice(0, 14)}${Math.floor(Math.random() * 9000 + 1000)}`, '');
    void e;
  }
  await run(({ db, m }) =>
    m.fs.setDoc(m.fs.doc(db, 'users', uid), { name: name.trim() || u, photo: '', bio: '', share: true, nowPlaying: null, createdAt: Date.now() }, { merge: true }),
  );
  await run(({ m }) => m.auth.sendEmailVerification(cred.user)).catch(() => {});
}

export const signIn = (email: string, password: string) => run(({ auth, m }) => m.auth.signInWithEmailAndPassword(auth, email.trim(), password)).then(() => {});
export const signOutNow = () => run(({ auth, m }) => m.auth.signOut(auth));
export const resetPassword = (email: string) => run(({ auth, m }) => m.auth.sendPasswordResetEmail(auth, email.trim()));
export const resendVerification = () =>
  run(async ({ auth, m }) => {
    if (auth.currentUser) await m.auth.sendEmailVerification(auth.currentUser);
  });
/** Vuelve a leer si el correo ya está verificado (después de pulsar el enlace del correo). */
export const refreshUser = () =>
  run(async ({ auth }) => {
    const u = auth.currentUser;
    if (!u) return;
    await u.reload();
    setAccount({ user: { uid: u.uid, email: u.email ?? '', verified: u.emailVerified } });
  });

export async function updateProfile(p: Partial<Pick<Profile, 'name' | 'bio' | 'photo' | 'share' | 'username'>>) {
  const me = account.profile;
  const uid = account.user?.uid;
  if (!uid) throw new Error('Entra en tu cuenta primero.');
  const { username, ...rest } = p;
  if (username !== undefined) await claimUsername(uid, username, me?.username ?? '');
  if (rest.share === false) Object.assign(rest, { nowPlaying: null });
  if (Object.keys(rest).length) await run(({ db, m }) => m.fs.setDoc(m.fs.doc(db, 'users', uid), rest, { merge: true }));
}

export async function deleteAccount() {
  const uid = account.user?.uid;
  if (!uid) return;
  const username = account.profile?.username;
  await run(async ({ auth, db, m }) => {
    const sync = await import('./sync');
    sync.stopSync();
    await sync.deleteRemoteLibrary(db, m.fs, uid);
    const remote = await import('./remote');
    remote.stopRemote();
    await remote.deleteRemoteDevices(db, m.fs, uid);
    const following = await m.fs.getDocs(m.fs.collection(db, 'users', uid, 'following'));
    await Promise.all(following.docs.map((d) => m.fs.deleteDoc(d.ref)));
    if (username) await m.fs.deleteDoc(m.fs.doc(db, 'usernames', username));
    await m.fs.deleteDoc(m.fs.doc(db, 'users', uid));
    if (auth.currentUser) await m.auth.deleteUser(auth.currentUser);
  });
}

/** Foto de perfil: se recorta en cuadrado y se guarda pequeña (sin servicio de archivos aparte). */
export async function photoFromFile(file: File, size = 160): Promise<string> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(img.src);
    throw new Error('No se puede leer esa imagen. Prueba con una foto JPG o PNG.');
  }
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  c.getContext('2d')!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
  URL.revokeObjectURL(img.src);
  return c.toDataURL('image/jpeg', 0.82);
}

// ---------------- lo que suena ahora ----------------
let lastShared = '';
export function shareNowPlaying(t: { title: string; artist: string; cover: string } | null) {
  const p = account.profile;
  if (account.status !== 'in' || !p?.share) return;
  const key = t ? `${t.artist}|${t.title}` : '';
  if (key === lastShared) return;
  lastShared = key;
  void run(({ db, m }) =>
    m.fs.setDoc(m.fs.doc(db, 'users', p.uid), { nowPlaying: t ? { ...t, at: Date.now() } : null }, { merge: true }),
  ).catch(() => {});
}

// ---------------- amigos ----------------
export async function findByUsername(name: string): Promise<Profile | null> {
  const u = normalizeUsername(name);
  if (!u) return null;
  return run(async ({ db, m }) => {
    const ref = await m.fs.getDoc(m.fs.doc(db, 'usernames', u));
    if (!ref.exists()) return null;
    const uid = ref.data().uid as string;
    const snap = await m.fs.getDoc(m.fs.doc(db, 'users', uid));
    return snap.exists() ? toProfile(uid, snap.data()) : null;
  });
}

export async function getProfile(uid: string): Promise<Profile | null> {
  return run(async ({ db, m }) => {
    const snap = await m.fs.getDoc(m.fs.doc(db, 'users', uid));
    return snap.exists() ? toProfile(uid, snap.data()) : null;
  });
}

/** A quién sigues (una lectura por persona; para elegir con quién compartir una lista). */
export async function listFollowing(): Promise<Profile[]> {
  return run(async ({ auth, db, m }) => {
    const me = auth.currentUser?.uid;
    if (!me) return [];
    const snap = await m.fs.getDocs(m.fs.collection(db, 'users', me, 'following'));
    const all = await Promise.all(snap.docs.slice(0, 100).map((d) => m.fs.getDoc(m.fs.doc(db, 'users', d.id)).catch(() => null)));
    return all.filter((s) => s?.exists()).map((s) => toProfile(s!.id, s!.data()!)).sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username, 'es'));
  });
}

/** ¿Sigues a esta persona? */
export async function isFollowing(uid: string): Promise<boolean> {
  if (followersStop) return followingIds.has(uid);
  return run(async ({ auth, db, m }) => {
    const me = auth.currentUser?.uid;
    if (!me) return false;
    const snap = await m.fs.getDoc(m.fs.doc(db, 'users', me, 'following', uid));
    return snap.exists();
  });
}

/** Espera a que se sepa si hay sesión (Firebase restaura la sesión al arrancar). */
export function whenAccountKnown(): Promise<Account> {
  if (account.status !== 'loading') return Promise.resolve(account);
  void boot();
  return new Promise((resolve) => {
    const l = () => {
      if (account.status === 'loading') return;
      listeners.delete(l);
      resolve(account);
    };
    listeners.add(l);
  });
}

export async function follow(uid: string) {
  const me = account.user?.uid;
  if (!me) throw new Error('Entra en tu cuenta primero.');
  if (uid === me) throw new Error('Ese eres tú.');
  await run(async ({ db, m }) => {
    const since = Date.now();
    const b = m.fs.writeBatch(db);
    b.set(m.fs.doc(db, 'users', me, 'following', uid), { uid, since });
    // y en su lista de «Te siguen», para que se entere
    b.set(m.fs.doc(db, 'users', uid, 'followers', me), { uid: me, since });
    await b.commit();
  });
}
export async function unfollow(uid: string) {
  const me = account.user?.uid;
  if (!me) return;
  await run(async ({ db, m }) => {
    await m.fs.deleteDoc(m.fs.doc(db, 'users', me, 'following', uid));
    await m.fs.deleteDoc(m.fs.doc(db, 'users', uid, 'followers', me)).catch(() => {});
  });
}

// ---------------- te siguen ----------------
export interface Follower extends Profile {
  since: number;
  /** tú también le sigues */
  following: boolean;
}
const SEEN_KEY = 'onda.followersSeen';
let followers: Follower[] = [];
let followersSeen = Number(localStorage.getItem(SEEN_KEY) || 0);
const followerListeners = new Set<() => void>();
let followersSnap = { list: followers, seen: followersSeen };
const emitFollowers = () => {
  followersSnap = { list: followers, seen: followersSeen };
  followerListeners.forEach((l) => l());
};
/** Quién te sigue y desde cuándo miraste la lista por última vez. */
export const useFollowers = () =>
  useSyncExternalStore(
    (l) => {
      followerListeners.add(l);
      return () => followerListeners.delete(l);
    },
    () => followersSnap,
  );
/** Cuántos te han añadido desde la última vez que abriste Amigos. */
export const newFollowersCount = (s: { list: Follower[]; seen: number }) => s.list.filter((f) => f.since > s.seen).length;
export function markFollowersSeen() {
  followersSeen = Date.now();
  localStorage.setItem(SEEN_KEY, String(followersSeen));
  emitFollowers();
}
let followersStop: (() => void) | null = null;
/** A quién sigues y quién te sigue (uids): sirven para «Os seguís» y «Te sigue» sin leer nada más. */
let followingIds = new Set<string>();
let followerIds = new Set<string>();
const relListeners = new Set<() => void>();
function stopFollowers() {
  followersStop?.();
  followersStop = null;
  followers = [];
  followingIds = new Set();
  followerIds = new Set();
  emitFollowers();
  relListeners.forEach((l) => l());
}
function startFollowers(db: Firestore, fs: typeof import('firebase/firestore'), me: string) {
  stopFollowers();
  // Quien siguió a alguien antes de que existiera «Te siguen»: se le apunta ahora en su lista
  const flag = `onda.followersBackfill.${me}`;
  if (!localStorage.getItem(flag))
    void fs
      .getDocs(fs.collection(db, 'users', me, 'following'))
      .then(async (snap) => {
        await Promise.all(snap.docs.map((d) => fs.setDoc(fs.doc(db, 'users', d.id, 'followers', me), { uid: me, since: Number(d.data().since) || Date.now() })));
        localStorage.setItem(flag, '1');
      })
      .catch(() => {});
  let seq = 0;
  // la primera vez en este aparato no se avisa de los seguidores que ya tenías
  if (!localStorage.getItem(`onda.followersNotified.${me}`)) localStorage.setItem(`onda.followersNotified.${me}`, String(Date.now()));
  // Perfiles de quien te sigue: se leen una vez cada uno (antes, cada cambio volvía a leerlos todos)
  const profiles = new Map<string, Profile | null>();
  let docs: { id: string; since: number }[] = [];
  const rebuild = () => {
    followers = docs
      .map((d) => {
        const p = profiles.get(d.id);
        return p ? { ...p, since: d.since, following: followingIds.has(d.id) } : null;
      })
      .filter((x): x is Follower => !!x)
      .sort((a, b) => b.since - a.since);
    emitFollowers();
  };
  const followingStop = fs.onSnapshot(
    fs.collection(db, 'users', me, 'following'),
    (snap) => {
      followingIds = new Set(snap.docs.map((d) => d.id));
      rebuild();
      relListeners.forEach((l) => l());
    },
    () => {},
  );
  const followersOnly = fs.onSnapshot(
    fs.collection(db, 'users', me, 'followers'),
    async (snap) => {
      const my = ++seq;
      docs = snap.docs.map((d) => ({ id: d.id, since: Number(d.data().since) || 0 }));
      followerIds = new Set(docs.map((d) => d.id));
      relListeners.forEach((l) => l());
      const missing = docs.filter((d) => !profiles.has(d.id));
      await Promise.all(
        missing.map(async (d) => {
          const p = await fs.getDoc(fs.doc(db, 'users', d.id)).catch(() => null);
          profiles.set(d.id, p?.exists() ? toProfile(d.id, p.data()) : null);
        }),
      );
      if (my !== seq) return;
      rebuild();
      // aviso del sistema por los seguidores nuevos (una vez cada uno, y solo con Onda escondida)
      const NOTIFIED = `onda.followersNotified.${me}`;
      const last = Number(localStorage.getItem(NOTIFIED) || 0);
      const fresh = followers.filter((f) => f.since > Math.max(last, followersSeen));
      if (followers[0]) localStorage.setItem(NOTIFIED, String(Math.max(last, followers[0].since)));
      if (!fresh.length || !appHidden()) return;
      const { notify } = await import('./notify');
      const who = fresh[0].name || 'Alguien';
      void notify(fresh.length === 1 ? `${who} te sigue` : `${who} y ${fresh.length - 1} más te siguen`, 'Ábrelo en Amigos para seguirle también.');
    },
    () => {
      /* sin reglas nuevas todavía: la lista se queda vacía */
    },
  );
  followersStop = () => {
    followingStop();
    followersOnly();
  };
}

export interface Friend extends Profile {
  /** también te sigue */
  mutual: boolean;
}

/** Escucha en directo la lista de amigos (a quién sigues) con lo que están escuchando. */
export function watchFriends(onChange: (friends: Friend[]) => void, onError: (e: Error) => void): () => void {
  const me = account.user?.uid;
  if (!me) return () => {};
  let stopped = false;
  const subs = new Map<string, Unsubscribe>();
  const data = new Map<string, Friend>();
  let listUnsub: Unsubscribe | null = null;
  const emit = () => onChange([...data.values()].sort((a, b) => (b.nowPlaying?.at ?? 0) - (a.nowPlaying?.at ?? 0) || a.name.localeCompare(b.name, 'es')));

  void load()
    .then(({ db, m }) => {
      if (stopped) return;
      listUnsub = m.fs.onSnapshot(
        m.fs.collection(db, 'users', me, 'following'),
        (snap) => {
          const ids = new Set(snap.docs.map((d) => d.id));
          for (const [id, un] of subs) {
            if (!ids.has(id)) {
              un();
              subs.delete(id);
              data.delete(id);
            }
          }
          for (const id of ids) {
            if (subs.has(id)) continue;
            subs.set(
              id,
              m.fs.onSnapshot(m.fs.doc(db, 'users', id), (s) => {
                if (!s.exists()) {
                  data.delete(id);
                  return emit();
                }
                // «Te sigue» sale de tu lista de seguidores (ya está en memoria): sin otra lectura
                data.set(id, { ...toProfile(id, s.data()), mutual: followerIds.has(id) });
                emit();
              }),
            );
          }
          if (!ids.size) emit();
        },
        (e) => onError(friendly(e)),
      );
    })
    .catch((e) => onError(friendly(e)));

  // si alguien empieza o deja de seguirte, se actualiza «Te sigue»
  const onRel = () => {
    for (const [id, f] of data) data.set(id, { ...f, mutual: followerIds.has(id) });
    if (data.size) emit();
  };
  relListeners.add(onRel);

  return () => {
    stopped = true;
    relListeners.delete(onRel);
    listUnsub?.();
    subs.forEach((u) => u());
  };
}
