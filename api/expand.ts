// Función de Vercel: abre un enlace corto de compartir (Deezer, Spotify) y devuelve a dónde lleva,
// para importar la lista. Solo para estos sitios.
//   GET /api/expand?url=https://link.deezer.com/s/XXXX

const SHORT = /^https:\/\/(link\.deezer\.com|deezer\.page\.link|dzr\.page\.link|spotify\.link|spotify\.app\.link)\//;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36';

export async function expand(link: string): Promise<string> {
  let url = link.trim();
  if (!SHORT.test(url)) throw new Error('Ese enlace no es de compartir de Deezer ni de Spotify.');
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(url, { redirect: 'manual', headers: { 'user-agent': UA } });
    const to = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && to) {
      url = new URL(to, url).toString();
      if (!SHORT.test(url)) break;
      continue;
    }
    // algunas páginas llevan con HTML en vez de redirigir: se busca el enlace de verdad
    const html = res.ok ? await res.text() : '';
    const found = /https:\/\/(?:www\.)?deezer\.com\/(?:[a-z]{2}\/)?(?:playlist|album)\/\d+|https:\/\/open\.spotify\.com\/(?:playlist|album|track)\/[A-Za-z0-9]+/.exec(html)?.[0];
    if (found) url = found;
    break;
  }
  if (/deezer-links-404|^https:\/\/open\.spotify\.com\/*$/.test(url) || SHORT.test(url)) throw new Error('Ese enlace ya no funciona o no lleva a una lista.');
  return url;
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = await expand(new URL(request.url).searchParams.get('url') ?? '');
    return Response.json({ url }, { headers: { 'cache-control': 's-maxage=86400' } });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
}
