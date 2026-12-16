// Mudanza de onda-spotify.vercel.app a onda-app.vercel.app (en el navegador).
// Cada dirección guarda sus datos aparte, así que:
//  - quien llega a la de antes sin nada guardado pasa directamente a la nueva;
//  - quien tiene favoritos, listas o historial ve un aviso con «Llevar mis datos»: se pasa a la
//    nueva con todo comprimido en el enlace (tras el «#», no va a ningún servidor) y la nueva lo
//    guarda sin pisar nada de lo que ya tuviera.
// Las apps de Android y PC siguen usando la dirección de antes por dentro: ahí no se muda nada.
import { useSyncExternalStore } from 'react';
import { isNativeApp } from './device';
import { putBig } from './bigStore';
import { playsStore } from './store';
import type { Play } from './types';

const TEST = import.meta.env.DEV && import.meta.env.VITE_MOVE_TEST === '1';
export const OLD = TEST ? 'http://127.0.0.1:5173' : 'https://onda-spotify.vercel.app';
export const NEW = TEST ? 'http://localhost:5173' : 'https://onda-app.vercel.app';
const MOVED = 'onda.moved';
const DATA_KEYS = ['onda.favorites', 'onda.playlists', 'onda.savedArtists', 'onda.savedAlbums'];

type State = 'none' | 'ask' | 'moving' | 'blocked';
let state: State = 'none';
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
};
export const useMoveState = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
  );

// la dirección con la que se abrió (antes de que Onda quite de ella el enlace de canción, sala o perfil)
const START = location.pathname + location.search + location.hash;
const go = () => location.replace(NEW + START);
const hasList = (k: string) => {
  try {
    const v = JSON.parse(localStorage.getItem(k) || '[]');
    return Array.isArray(v) && v.length > 0;
  } catch {
    return false;
  }
};

// ---------- en la dirección de antes ----------
if (location.origin === OLD && !isNativeApp) {
  if (localStorage.getItem(MOVED) === '1') go();
  else
    void playsStore.ready.then(() => {
      if (playsStore.get().length || DATA_KEYS.some(hasList)) set('ask');
      else {
        localStorage.setItem(MOVED, '1');
        go();
      }
    });
}

// Los datos viajan en el propio enlace, tras el «#» (no llega a ningún servidor), comprimidos.
async function pack(obj: unknown) {
  const gz = new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(gz).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function unpack<T>(b64: string): Promise<T> {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return JSON.parse(text) as T;
}

/** «Llevar mis datos»: pasa a la nueva dirección con todo lo guardado aquí. */
export async function moveNow() {
  set('moving');
  try {
    const ls: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith('onda.') && k !== MOVED) ls[k] = localStorage.getItem(k)!;
    }
    let plays = playsStore.get();
    let data = await pack({ ls, plays });
    // enlaces muy largos: se lleva solo lo más reciente del historial
    for (let keep = 5000; data.length > 1_500_000 && keep >= 500; keep = Math.floor(keep / 2)) {
      plays = plays.slice(-keep);
      data = await pack({ ls, plays });
    }
    localStorage.setItem(MOVED, '1');
    location.replace(`${NEW}/#mudanza=${data}`);
  } catch {
    set('blocked');
  }
}

/** Seguir aquí por ahora (el aviso vuelve la próxima vez). */
export const moveLater = () => set('none');

// ---------- en la dirección nueva: recibir la mudanza ----------
if (location.origin === NEW && location.hash.startsWith('#mudanza=')) {
  const raw = location.hash.slice('#mudanza='.length);
  history.replaceState(history.state, '', location.pathname + location.search);
  void (async () => {
    try {
      const { ls, plays } = await unpack<{ ls: Record<string, string>; plays: Play[] }>(raw);
      // lo que ya hubiera aquí manda; solo se añade lo que falta
      for (const [k, v] of Object.entries(ls ?? {})) if (typeof v === 'string' && localStorage.getItem(k) == null) localStorage.setItem(k, v);
      await playsStore.ready;
      const seen = new Set(playsStore.get().map((p) => `${p.id}@${p.ts}`));
      const merged = [...playsStore.get(), ...(plays ?? []).filter((p) => !seen.has(`${p.id}@${p.ts}`))].sort((a, b) => a.ts - b.ts);
      await putBig('onda.plays', merged);
      localStorage.setItem('onda.movedIn', String(Date.now()));
    } catch {
      /* enlace roto: se sigue sin los datos */
    }
    location.reload(); // que todo se lea ya con los datos traídos
  })();
}
