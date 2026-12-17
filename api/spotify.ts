// Función de Vercel: lee una playlist o álbum público de Spotify (sin iniciar sesión) y devuelve
// las canciones.
//   GET /api/spotify?url=https://open.spotify.com/playlist/XXXX
//
// Dos formas:
//  - Con la API oficial de Spotify (si en Vercel están SPOTIFY_CLIENT_ID y SPOTIFY_CLIENT_SECRET, de
//    una app creada en developer.spotify.com): la lista entera, hasta 2000 canciones.
//  - Sin ellas, con su página "embed" pública, que solo enseña las primeras 100. Entonces se avisa
//    con partial: true, para que una lista enlazada no crea que se quitaron las demás.

export interface SpotifyList {
  name: string;
  cover: string;
  tracks: { title: string; artist: string; durationMs: number }[];
  /** la lista puede tener más canciones de las que se han podido leer */
  partial?: boolean;
}

const EMBED_MAX = 100;
const MAX = 2000;

let token: { value: string; until: number } | null = null;
/** Clave de la API oficial (credenciales de la app, sin cuenta de usuario). null si no está configurada. */
async function apiToken(): Promise<string | null> {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (token && token.until > Date.now() + 60_000) return token.value;
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) return null;
  const d = (await r.json()) as { access_token: string; expires_in: number };
  token = { value: d.access_token, until: Date.now() + d.expires_in * 1000 };
  return token.value;
}

interface ApiTrack {
  name: string;
  duration_ms: number;
  artists?: { name: string }[];
}
/** Con la API oficial. null si no se puede (sin configurar, o una lista que la API no deja leer). */
async function readApi(type: string, id: string): Promise<SpotifyList | null> {
  const tk = await apiToken();
  if (!tk) return null;
  const get = async (u: string) => {
    const r = await fetch(u, { headers: { authorization: `Bearer ${tk}` } });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  try {
    const conv = (t: ApiTrack | null) => (t?.name ? { title: t.name, artist: t.artists?.[0]?.name ?? '', durationMs: t.duration_ms ?? 0 } : null);
    if (type === 'track') {
      const t = (await get(`https://api.spotify.com/v1/tracks/${id}`)) as ApiTrack & { album?: { images?: { url: string }[] } };
      return { name: t.name, cover: t.album?.images?.[0]?.url ?? '', tracks: [conv(t)!] };
    }
    const meta = await get(`https://api.spotify.com/v1/${type}s/${id}?fields=name,images`);
    const tracks: SpotifyList['tracks'] = [];
    let next: string | null = type === 'album' ? `https://api.spotify.com/v1/albums/${id}/tracks?limit=50` : `https://api.spotify.com/v1/playlists/${id}/tracks?limit=100&fields=next,items(track(name,duration_ms,artists(name)))`;
    while (next && tracks.length < MAX) {
      const page = (await get(next)) as { next: string | null; items: (ApiTrack | { track: ApiTrack | null })[] };
      for (const it of page.items) {
        const t = conv('track' in it ? it.track : (it as ApiTrack));
        if (t) tracks.push(t);
      }
      next = page.next;
    }
    return { name: meta.name ?? 'Lista de Spotify', cover: meta.images?.[0]?.url ?? '', tracks, partial: !!next };
  } catch {
    return null; // p. ej. listas propias de Spotify, que la API no enseña: se usa la página pública
  }
}

export async function readSpotify(link: string): Promise<SpotifyList> {
  const m = /(?:open\.spotify\.com\/(?:intl-\w+\/)?(?:embed\/)?|spotify:)(playlist|album|track)[/:]([A-Za-z0-9]{10,})/.exec(link);
  if (!m) throw new Error('No es un enlace de una lista, álbum o canción de Spotify.');
  const [, type, id] = m;
  const viaApi = await readApi(type, id);
  if (viaApi?.tracks.length) return viaApi;
  const res = await fetch(`https://open.spotify.com/embed/${type}/${id}`, {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36', 'accept-language': 'es' },
  });
  if (res.status === 404) throw new Error('Esa lista no existe o es privada.');
  if (!res.ok) throw new Error(`Spotify ha respondido con un error (${res.status}).`);
  const html = await res.text();
  const data = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!data) throw new Error('No he podido leer la lista de Spotify.');
  const e = JSON.parse(data)?.props?.pageProps?.state?.data?.entity;
  if (!e) throw new Error('Esa lista no existe o es privada.');
  const list: { title: string; subtitle: string; duration: number }[] =
    e.trackList ?? (type === 'track' ? [{ title: e.name ?? e.title, subtitle: (e.artists ?? []).map((a: { name: string }) => a.name).join(', '), duration: e.duration }] : []);
  const covers: { url: string; width: number | null }[] = e.coverArt?.sources ?? e.visualIdentity?.image ?? [];
  return {
    // la página pública corta en 100: puede haber más
    partial: type === 'playlist' && list.length >= EMBED_MAX,
    name: e.name ?? e.title ?? 'Lista de Spotify',
    cover: covers.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? '',
    tracks: list.map((t) => ({
      title: t.title,
      artist: (t.subtitle ?? '').split(',')[0].trim(),
      durationMs: t.duration ?? 0,
    })),
  };
}

/** Ids de canción en un texto: enlaces open.spotify.com/track/… o spotify:track:… (los que copia la app de Spotify). */
export function trackIds(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/g)) out.push(m[1]);
  return out;
}

export const TRACKS_MAX = 50;

/**
 * Varias canciones sueltas a la vez (hasta 50), cada una por su página pública: así se puede leer
 * una lista entera copiando sus canciones en la app de Spotify, sin el límite de 100 de las listas.
 * Las que no se pueden leer vuelven como null.
 */
async function readTracks(ids: string[]) {
  const out: ({ id: string; title: string; artist: string; durationMs: number } | null)[] = new Array(ids.length).fill(null);
  let next = 0;
  const one = async (id: string) => {
    for (let tryNo = 0; tryNo < 2; tryNo++) {
      try {
        const r = await readSpotify(`https://open.spotify.com/track/${id}`);
        const t = r.tracks[0];
        return t?.title ? { id, ...t } : null;
      } catch (e) {
        // una canción que no existe no se reintenta; un tropiezo de red o «demasiadas peticiones», sí
        if (/no existe|privada/.test((e as Error).message)) return null;
        await new Promise((ok) => setTimeout(ok, 800));
      }
    }
    return null;
  };
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < ids.length) {
        const i = next++;
        out[i] = await one(ids[i]);
      }
    }),
  );
  return out;
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const tracks = params.get('tracks');
  if (tracks !== null) {
    const ids = tracks.split(',').filter((x) => /^[A-Za-z0-9]{22}$/.test(x)).slice(0, TRACKS_MAX);
    if (!ids.length) return Response.json({ error: 'No hay canciones de Spotify en ese texto.' }, { status: 400 });
    return Response.json({ tracks: await readTracks(ids) }, { headers: { 'cache-control': 's-maxage=86400' } });
  }
  const url = params.get('url') ?? '';

  try {
    const list = await readSpotify(url);
    return Response.json(list, { headers: { 'cache-control': 's-maxage=600' } });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}
