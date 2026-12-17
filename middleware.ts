// Vista previa bonita al compartir enlaces de Onda (WhatsApp, Instagram, Telegram, Discord…).
// Esas apps leen la página sin ejecutar JavaScript, así que solo ven el título y la imagen generales
// de Onda. Aquí, SOLO para sus lectores de enlaces, se devuelve una página corta con el título y la
// portada de lo que se comparte: una lista, una canción, un perfil o una sala. A las personas no les
// cambia nada: les llega la Onda de siempre.
//
// También sirve /og/cover?l=ID: la portada propia de una lista (que se guarda como data:image).

export const config = { matcher: ['/', '/og/cover'] };

const BOTS = /WhatsApp|facebookexternalhit|Facebot|meta-externalagent|Twitterbot|TelegramBot|Discordbot|Slackbot|LinkedInBot|Pinterest|SkypeUriPreview|redditbot|Applebot|vkShare|Iframely|Embedly|Mastodon|Signal|Googlebot|bingbot|DuckDuckBot|Snapchat|Viber|Line\//i;
const PROJECT = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_FIREBASE_PROJECT_ID || 'onda-1be45';
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const DEFAULT_IMG = 'pwa-512x512.png';

export interface Preview {
  title: string;
  description: string;
  image: string;
  /** imagen cuadrada pequeña (portada, foto) o grande */
  big: boolean;
}

type FsValue = Record<string, unknown>;
const str = (v: FsValue | undefined) => (v && typeof v.stringValue === 'string' ? v.stringValue : '');
const num = (v: FsValue | undefined) => (v ? Number(v.integerValue ?? v.doubleValue ?? 0) : 0);

async function getListDoc(id: string, fetchFn: typeof fetch): Promise<Record<string, FsValue> | null> {
  if (!/^[\w-]{6,60}$/.test(id)) return null;
  const r = await fetchFn(`${FS}/lists/${encodeURIComponent(id)}`);
  if (!r.ok) return null;
  return ((await r.json()) as { fields?: Record<string, FsValue> }).fields ?? null;
}

function firstArt(fields: Record<string, FsValue>): string {
  const vals = ((fields.tracks?.arrayValue as { values?: FsValue[] } | undefined)?.values ?? []) as FsValue[];
  for (const v of vals) {
    const f = (v.mapValue as { fields?: Record<string, FsValue> } | undefined)?.fields ?? {};
    const art = str(f.cover) || str(f.thumb) || (str(f.id) ? `https://i.ytimg.com/vi/${str(f.id)}/hqdefault.jpg` : '');
    if (art.startsWith('https://')) return art;
  }
  return '';
}

/** Qué enseñar para un enlace de Onda (null: el de siempre). */
export async function buildPreview(href: string, fetchFn: typeof fetch = fetch): Promise<Preview | null> {
  const u = new URL(href);
  const p = u.searchParams;
  const site = `${u.origin}/`;
  const list = p.get('l');
  if (list) {
    const f = await getListDoc(list, fetchFn).catch(() => null);
    if (!f) return null;
    const name = str(f.name) || 'Lista';
    const owner = str(f.ownerName);
    const n = num(f.n);
    const cover = str(f.cover);
    const image = cover.startsWith('data:image/') ? `${site}og/cover?l=${encodeURIComponent(list)}` : cover.startsWith('https://') ? cover : firstArt(f) || site + DEFAULT_IMG;
    return {
      title: list.startsWith('fav_') ? `Favoritos de ${owner || 'alguien'}` : name,
      description: `${owner ? `Lista de ${owner} · ` : ''}${n} ${n === 1 ? 'canción' : 'canciones'}. Escúchala gratis en Onda.`,
      image,
      big: false,
    };
  }
  const title = p.get('c');
  if (title) {
    const artist = p.get('a') ?? '';
    const yt = p.get('yt') ?? '';
    const dz = Number(p.get('dz')) || 0;
    let image = /^[\w-]{11}$/.test(yt) ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : '';
    if (dz) {
      const r = await fetchFn(`https://api.deezer.com/track/${dz}`).catch(() => null);
      const d = r?.ok ? ((await r.json().catch(() => null)) as { album?: { cover_xl?: string } } | null) : null;
      if (d?.album?.cover_xl) image = d.album.cover_xl;
    }
    return {
      title: artist ? `${title.slice(0, 120)} · ${artist.slice(0, 80)}` : title.slice(0, 120),
      description: 'Escúchala gratis en Onda, con letra y sin anuncios.',
      image: image || site + DEFAULT_IMG,
      big: false,
    };
  }
  const room = (p.get('sala') ?? '').toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(room))
    return {
      title: 'Únete a mi sala en Onda',
      description: `Escuchemos lo mismo a la vez. Código de sala: ${room}.`,
      image: site + DEFAULT_IMG,
      big: false,
    };
  const user = (p.get('u') ?? '').replace(/^@/, '').toLowerCase();
  if (/^[a-z0-9._]{3,20}$/.test(user))
    return {
      title: `@${user} en Onda`,
      description: `Sigue a @${user}, mira lo que escucha y sus listas. Música gratis, con letras y escuchar juntos.`,
      image: site + DEFAULT_IMG,
      big: false,
    };
  return null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function previewHtml(pv: Preview, url: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>${esc(pv.title)}</title>
<meta name="description" content="${esc(pv.description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Onda">
<meta property="og:title" content="${esc(pv.title)}">
<meta property="og:description" content="${esc(pv.description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(pv.image)}">
<meta name="twitter:card" content="${pv.big ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${esc(pv.title)}">
<meta name="twitter:description" content="${esc(pv.description)}">
<meta name="twitter:image" content="${esc(pv.image)}">
</head><body><h1>${esc(pv.title)}</h1><p>${esc(pv.description)}</p><p><a href="${esc(url)}">Abrir en Onda</a></p></body></html>`;
}

/** Portada propia de una lista (data:image/jpeg;base64,…) como imagen normal. */
async function coverImage(id: string): Promise<Response> {
  const f = await getListDoc(id, fetch).catch(() => null);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(str(f?.cover));
  if (!m) return new Response('No hay portada', { status: 404 });
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { 'Content-Type': m[1], 'Cache-Control': 'public, max-age=3600, s-maxage=3600' } });
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname === '/og/cover') return coverImage(url.searchParams.get('l') ?? '');
  // personas y enlaces sin nada que enseñar: Onda de siempre
  if (!url.search || !BOTS.test(request.headers.get('user-agent') ?? '')) return undefined;
  const pv = await buildPreview(request.url).catch(() => null);
  if (!pv) return undefined;
  return new Response(previewHtml(pv, request.url), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600, s-maxage=600' },
  });
}
