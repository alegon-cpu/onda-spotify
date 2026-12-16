// Función de Vercel: busca vídeos en YouTube leyendo la página de resultados, sin gastar el cupo
// de la API oficial (que solo da ~100 búsquedas al día). Devuelve id, título, canal y duración.
//   GET /api/yt?q=artista+cancion

export interface YtHit {
  id: string;
  title: string;
  channel: string;
  durationMs: number;
}

const toMs = (s: string) => s.split(':').reduce((acc, n) => acc * 60 + Number(n || 0), 0) * 1000;
const text = (x: { simpleText?: string; runs?: { text: string }[] } | undefined) => x?.simpleText ?? x?.runs?.map((r) => r.text).join('') ?? '';

interface VideoRenderer {
  videoId: string;
  title?: { runs?: { text: string }[]; simpleText?: string };
  ownerText?: { runs?: { text: string }[] };
  longBylineText?: { runs?: { text: string }[] };
  lengthText?: { simpleText?: string };
}

/** Busca dentro de un objeto el primer texto con forma de duración ("4:12"). */
function findDuration(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node)) {
    for (const x of node) {
      const d = findDuration(x);
      if (d) return d;
    }
    return '';
  }
  const o = node as Record<string, unknown>;
  if (typeof o.text === 'string' && /^\d+(:\d{2})+$/.test(o.text)) return o.text;
  for (const k in o) {
    const d = findDuration(o[k]);
    if (d) return d;
  }
  return '';
}

/** Nombre del canal: sale en la etiqueta del avatar ("Ir al canal X"). */
function channelOf(meta: Record<string, any> | undefined): string {
  const label: string = meta?.image?.decoratedAvatarViewModel?.a11yLabel ?? '';
  return label.replace(/^(?:Ir al canal|Go to channel)\s+/i, '').trim();
}

/** El formato nuevo de YouTube ("lockupViewModel") pasado al de siempre. */
function fromLockup(v: Record<string, any>): VideoRenderer | null {
  if (v.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' || !v.contentId) return null;
  const meta = v.metadata?.lockupMetadataViewModel;
  const parts: { text?: { content?: string } }[] = meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts ?? [];
  const len = findDuration(v.contentImage);
  return {
    videoId: v.contentId,
    title: { simpleText: meta?.title?.content ?? '' },
    ownerText: { runs: [{ text: channelOf(meta) || (parts.find((x) => x.text?.content)?.text?.content ?? '') }] },
    lengthText: len ? { simpleText: len } : undefined,
  };
}

/** Recorre el JSON de la página y recoge los resultados de vídeo (YouTube usa dos formatos). */
function collect(node: unknown, out: VideoRenderer[]) {
  if (!node || typeof node !== 'object' || out.length >= 15) return;
  if (Array.isArray(node)) {
    for (const x of node) collect(x, out);
    return;
  }
  const o = node as Record<string, any>;
  if (o.videoRenderer && typeof o.videoRenderer === 'object') {
    out.push(o.videoRenderer as VideoRenderer);
    return;
  }
  if (o.lockupViewModel && typeof o.lockupViewModel === 'object') {
    const v = fromLockup(o.lockupViewModel);
    if (v) out.push(v);
    return;
  }
  for (const k in o) collect(o[k], out);
}

export async function searchYouTube(q: string): Promise<YtHit[]> {
  // A veces YouTube falla o devuelve una página rara: se reintenta una vez
  try {
    const r = await searchOnce(q);
    if (r.length) return r;
  } catch {
    /* reintento */
  }
  return searchOnce(q);
}

async function searchOnce(q: string): Promise<YtHit[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D&hl=es&gl=ES`;
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36',
      'accept-language': 'es-ES,es;q=0.9',
      // Sin esto YouTube puede responder con la página de aceptar cookies
      cookie: 'CONSENT=YES+1; SOCS=CAI',
    },
  });
  if (!res.ok) throw new Error(`YouTube ha respondido con un error (${res.status}).`);
  return parseResults(await res.text());
}

/** Saca los vídeos de la página de resultados (separado para poder probarlo sin internet). */
export function parseResults(html: string): YtHit[] {
  const m = /var ytInitialData = (\{[\s\S]*?\});<\/script>/.exec(html);
  if (!m) throw new Error('No he podido leer los resultados de YouTube.');
  const found: VideoRenderer[] = [];
  collect(JSON.parse(m[1]), found);
  return found
    .filter((v) => v.videoId && v.lengthText) // sin duración = directo
    .slice(0, 10)
    .map((v) => ({
      id: v.videoId,
      title: text(v.title),
      channel: text(v.ownerText ?? v.longBylineText),
      durationMs: toMs(v.lengthText?.simpleText ?? ''),
    }));
}

export async function GET(request: Request): Promise<Response> {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().slice(0, 200);
  if (!q) return Response.json({ error: 'Falta la búsqueda.' }, { status: 400 });
  try {
    const items = await searchYouTube(q);
    // Una respuesta vacía suele ser un fallo puntual de YouTube: no se guarda (si no, esa canción
    // no se encontraría en todo el día para nadie)
    const cache = items.length ? 's-maxage=86400, stale-while-revalidate=604800' : 'no-store';
    return Response.json({ items }, { headers: { 'cache-control': cache } });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
