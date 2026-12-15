// Enlaces de Onda para compartir: una canción (se abre en Onda, no en YouTube) o una sala de
// «Escuchar juntos». Al abrir uno, Onda lo lee de la dirección y luego la deja limpia.
import type { Track } from './types';

export const SITE = 'https://onda-spotify.vercel.app/';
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

/** Compartir con el menú del móvil; si no lo hay, copia el texto y el enlace. Devuelve 'copied' si copió. */
export async function shareLink(text: string, url: string): Promise<'shared' | 'copied' | 'cancel'> {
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

/** Lo que traía el enlace con el que se abrió Onda (se lee una vez, al arrancar). */
export const incoming: { song: Track | null; room: string | null } = (() => {
  const u = new URL(location.href);
  const p = u.searchParams;
  const title = p.get('c')?.slice(0, 200);
  const artist = p.get('a')?.slice(0, 200) ?? '';
  const yt = p.get('yt') ?? '';
  const dz = Number(p.get('dz')) || undefined;
  const room = (p.get('sala') ?? '').toUpperCase();
  const song: Track | null = title ? { id: /^[\w-]{11}$/.test(yt) ? yt : '', title, artist, thumb: '', durationMs: 0, dz } : null;
  if (title || p.has('sala')) {
    for (const k of ['c', 'a', 'dz', 'yt', 'sala']) p.delete(k);
    history.replaceState(history.state, '', u.toString());
  }
  return { song, room: CODE.test(room) ? room : null };
})();

/** Código de sala que llegó por enlace y aún no se ha usado (lo recoge Amigos → Escuchar juntos). */
export const PENDING_ROOM = 'onda.pendingRoom';
