// Enlaces de Onda para compartir: una canción (se abre en Onda, no en YouTube) o una sala de
// «Escuchar juntos». Al abrir uno, Onda lo lee de la dirección y luego la deja limpia.
import type { Track } from './types';
import { tr } from './i18n';

// Dirección pública de Onda (la de antes, onda-spotify, sigue funcionando: las apps la usan por dentro)
export const SITE = 'https://onda-app.vercel.app/';
const CODE = /^[A-Z0-9]{6}$/;

export function songLink(t: Track) {
  const u = new URL(SITE);
  u.searchParams.set('c', t.title);
  u.searchParams.set('a', t.artist);
  if (t.dz) u.searchParams.set('dz', String(t.dz));
  if (t.id) u.searchParams.set('yt', t.id);
  return u.toString();
}

export const roomLink = (code: string) => `${SITE}?sala=${encodeURIComponent(code)}`;
/** Tu perfil: quien lo abre va a Amigos con tu @usuario listo para seguirte */
export const profileLink = (username: string) => `${SITE}?u=${encodeURIComponent(username)}`;
/** Una lista pública (se ve aunque no tengas cuenta) */
export const listLink = (id: string) => `${SITE}?l=${encodeURIComponent(id)}`;

/** Compartir con el menú del móvil; si no lo hay, copia el texto y el enlace. Devuelve 'copied' si copió. */
export async function shareLink(text: string, url: string): Promise<'shared' | 'copied' | 'cancel'> {
  text = tr(text);
  try {
    if (navigator.share) {
      await navigator.share({ text, url });
      return 'shared';
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'copied';
  } catch {
    return 'cancel';
  }
}

export interface Incoming {
  song: Track | null;
  room: string | null;
  user: string | null;
  list: string | null;
}

/** Lee un enlace de Onda (canción, sala o perfil). */
export function parseLink(href: string): Incoming {
  const p = new URL(href, SITE).searchParams;
  const title = p.get('c')?.slice(0, 200);
  const artist = p.get('a')?.slice(0, 200) ?? '';
  const yt = p.get('yt') ?? '';
  const dz = Number(p.get('dz')) || undefined;
  const room = (p.get('sala') ?? '').toUpperCase();
  const user = (p.get('u') ?? '').replace(/^@/, '').toLowerCase();
  const list = p.get('l') ?? '';
  const song: Track | null = title ? { id: /^[\w-]{11}$/.test(yt) ? yt : '', title, artist, thumb: '', durationMs: 0, dz } : null;
  return { song, room: CODE.test(room) ? room : null, user: /^[a-z0-9._]{3,20}$/.test(user) ? user : null, list: /^[\w-]{6,60}$/.test(list) ? list : null };
}

/** Lo que traía el enlace con el que se abrió Onda (se lee una vez, al arrancar). */
export const incoming: Incoming = (() => {
  const u = new URL(location.href);
  const p = u.searchParams;
  const found = parseLink(u.toString());
  if (p.has('c') || p.has('sala') || p.has('u') || p.has('l')) {
    for (const k of ['c', 'a', 'dz', 'yt', 'sala', 'u', 'l']) p.delete(k);
    history.replaceState(history.state, '', u.toString());
  }
  return found;
})();

/** Código de sala que llegó por enlace y aún no se ha usado (lo recoge Amigos → Escuchar juntos). */
export const PENDING_ROOM = 'onda.pendingRoom';
/** @usuario que llegó por enlace de perfil (lo recoge Amigos para seguirle) */
export const PENDING_USER = 'onda.pendingUser';
