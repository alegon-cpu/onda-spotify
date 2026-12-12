// Función de Vercel: lee una playlist o álbum público de Spotify (sin iniciar sesión)
// a partir de su página "embed" y devuelve las canciones. Spotify muestra como mucho ~100.
//   GET /api/spotify?url=https://open.spotify.com/playlist/XXXX

export interface SpotifyList {
  name: string;
  cover: string;
  tracks: { title: string; artist: string; durationMs: number }[];
}

export async function readSpotify(link: string): Promise<SpotifyList> {
  const m = /(?:open\.spotify\.com\/(?:intl-\w+\/)?(?:embed\/)?|spotify:)(playlist|album|track)[/:]([A-Za-z0-9]{10,})/.exec(link);
  if (!m) throw new Error('No es un enlace de una lista, álbum o canción de Spotify.');
  const [, type, id] = m;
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
    name: e.name ?? e.title ?? 'Lista de Spotify',
    cover: covers.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url ?? '',
    tracks: list.map((t) => ({
      title: t.title,
      artist: (t.subtitle ?? '').split(',')[0].trim(),
      durationMs: t.duration ?? 0,
    })),
  };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url).searchParams.get('url') ?? '';
  try {
    const list = await readSpotify(url);
    return Response.json(list, { headers: { 'cache-control': 's-maxage=600' } });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}
