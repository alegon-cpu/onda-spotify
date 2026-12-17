// Función de Vercel: lee una lista o álbum público de Apple Music (sin iniciar sesión) a partir de
// su página web y devuelve las canciones. Apple enseña en la página las primeras (unas 100).
//   GET /api/apple?url=https://music.apple.com/es/playlist/…/pl.XXXX

export interface AppleList {
  name: string;
  cover: string;
  tracks: { title: string; artist: string; durationMs: number }[];
}

interface Item {
  title?: unknown;
  artistName?: unknown;
  duration?: unknown;
  contentDescriptor?: { kind?: string };
}

export async function readApple(link: string): Promise<AppleList> {
  const m = /^https:\/\/(?:embed\.)?music\.apple\.com\/([a-z]{2}\/)?(playlist|album)\/[^?#]*/.exec(link.trim());
  if (!m) throw new Error('No es un enlace de una lista o álbum de Apple Music.');
  const res = await fetch(m[0].replace('embed.music', 'music'), {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36', 'accept-language': 'es' },
  });
  if (res.status === 404) throw new Error('Esa lista no existe o es privada.');
  if (!res.ok) throw new Error(`Apple Music ha respondido con un error (${res.status}).`);
  const html = await res.text();
  const raw = /<script[^>]*id="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!raw) throw new Error('No he podido leer la lista de Apple Music.');
  const data = JSON.parse(raw);
  const songs: Item[] = [];
  const seen = new Set<unknown>();
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    const it = o as Item;
    if (typeof it.title === 'string' && typeof it.artistName === 'string' && (it.contentDescriptor?.kind === 'song' || typeof it.duration === 'number')) {
      songs.push(it);
      return;
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(data);
  const name = (/<meta property="og:title" content="([^"]*)"/.exec(html)?.[1] ?? 'Lista de Apple Music').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+(?:en|on)\s+Apple\s+Music\s*$/u, '');
  const cover = /<meta property="og:image" content="([^"]*)"/.exec(html)?.[1] ?? '';
  return {
    name,
    cover,
    tracks: songs.map((t) => ({
      title: t.title as string,
      artist: (t.artistName as string).split(/,| & /)[0].trim(),
      durationMs: typeof t.duration === 'number' ? t.duration : 0,
    })),
  };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url).searchParams.get('url') ?? '';
  try {
    const list = await readApple(url);
    return Response.json(list, { headers: { 'cache-control': 's-maxage=600' } });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}
