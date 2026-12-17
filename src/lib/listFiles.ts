// Leer listas de canciones desde archivos: CSV (de cualquier app o de Exportify, TuneMyMusic,
// Soundiiz…), M3U/M3U8, XSPF y la biblioteca de iTunes / Música. Sin dependencias, para poder probarlo.

export type Item = { title: string; artist: string; durationMs?: number };

/** Separa una línea CSV (con comillas y comas dentro de comillas). */
function csvRows(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : (first.includes('\t') ? '\t' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) row.push(cell), (cell = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** CSV de cualquier app: busca las columnas de título, artista y duración por su nombre. */
export function parseCsv(text: string): Item[] {
  const rows = csvRows(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  // Columnas que nunca son el título ni el artista: códigos y enlaces (Exportify trae «URI de la
  // canción» antes de «Nombre de la canción», y en cada idioma se llaman distinto). Se miran también
  // los valores: si casi todos son spotify:… o enlaces, esa columna tampoco vale.
  const sample = rows.slice(1, 40);
  const codeLike = (i: number) => {
    const vals = sample.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    return vals.length > 0 && vals.filter((v) => /^(spotify|apple|deezer|youtube):|^https?:\/\/|^[A-Za-z0-9]{22}$/.test(v)).length >= vals.length * 0.6;
  };
  const bad = head.map((h, i) => /\buri|url\b|\blink\b|enlace|\bisrc\b|\bupc\b|(^|[ _-])id$/.test(h) || codeLike(i));
  const find = (...names: RegExp[]) => {
    for (const n of names) {
      const i = head.findIndex((h, j) => !bad[j] && n.test(h));
      if (i >= 0) return i;
    }
    return -1;
  };
  const ti = find(
    /^(track|song)[ _-]?(name|title)$/,
    /^(nombre|t[ií]tulo) de la (canci[oó]n|pista)$/,
    /^(title|name|t[ií]tulo|nombre|canci[oó]n|song|track)$/,
    /title|t[ií]tulo|track|song|canci|nombre|name|titre|nom du|nome|titel|名/,
  );
  // el artista de la canción, no el del álbum
  const ai = find(
    /^artist[ _-]?name\(?s?\)?$/,
    /^nombre\(?s?\)? del artista$/,
    /^(artist|artists|artista|artistas|creator|interprete|int[eé]rprete)$/,
    /^(?!.*(album|álbum|disco)).*(artist|artista|künstler|artiste|sanatçı|艺人|アーティスト)/,
    /artist|artista/,
  );
  const di = find(
    /duration[ _]?\(?ms\)?|duraci[oó]n[ _]?\(?ms\)?|\(ms\)|milli|毫秒|ミリ秒/,
    /^(duration|duraci[oó]n|length|time|dur[eé]e|durata|dauer)$/,
    /duraci|duration|dur[eé]e|durata|dauer/,
  );
  if (ti < 0) throw new Error('No encuentro la columna con el título de las canciones en ese archivo.');
  const dur = (v: string | undefined) => {
    if (!v) return 0;
    const s = v.trim();
    if (/^\d+:\d{2}(:\d{2})?$/.test(s)) return s.split(':').reduce((a, b) => a * 60 + +b, 0) * 1000;
    const n = Number(s);
    if (!n) return 0;
    return n > 10_000 ? n : n * 1000; // milisegundos o segundos
  };
  return rows
    .slice(1)
    .map((r) => ({
      title: (r[ti] ?? '').trim(),
      // varios artistas separados por coma o punto y coma: el primero
      artist: ai >= 0 ? (r[ai] ?? '').split(/[;,]|\s+&\s+|\s+feat\.?\s+/i)[0].trim() : '',
      durationMs: dur(di >= 0 ? r[di] : undefined),
    }))
    .filter((t) => t.title);
}

/** M3U / M3U8: «#EXTINF:segundos,Artista - Canción»; si no hay, el nombre del archivo. */
export function parseM3u(text: string): Item[] {
  const out: Item[] = [];
  let info: { secs: number; label: string } | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/.exec(l);
    if (m) {
      info = { secs: Number(m[1]), label: m[2].trim() };
      continue;
    }
    if (l.startsWith('#')) continue;
    const label = info?.label || decodeURIComponent(l.split(/[\\/]/).pop() ?? '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^\d+[\s._-]+/, '');
    const am = /^(.+?)\s+[-–—]\s+(.+)$/.exec(label);
    out.push({ artist: am ? am[1].trim() : '', title: (am ? am[2] : label).trim(), durationMs: info && info.secs > 0 ? info.secs * 1000 : 0 });
    info = null;
  }
  return out.filter((t) => t.title);
}

/** XML: XSPF (<track><title><creator>) o la biblioteca de iTunes / Música (plist). */
export function parseXml(text: string): { name?: string; items: Item[] } {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('El archivo XML está dañado.');
  const xspf = [...doc.getElementsByTagName('track')].filter((t) => t.getElementsByTagName('title').length);
  if (xspf.length) {
    const get = (t: Element, n: string) => t.getElementsByTagName(n)[0]?.textContent?.trim() ?? '';
    return {
      name: doc.getElementsByTagName('playlist')[0]?.getElementsByTagName('title')[0]?.textContent?.trim(),
      items: xspf.map((t) => ({ title: get(t, 'title'), artist: get(t, 'creator'), durationMs: Number(get(t, 'duration')) || 0 })),
    };
  }
  // plist de iTunes: <key>Tracks</key><dict> con una <dict> por canción
  const dictVals = (d: Element) => {
    const o: Record<string, string> = {};
    const kids = [...d.children];
    for (let i = 0; i < kids.length - 1; i++) if (kids[i].tagName === 'key') o[kids[i].textContent ?? ''] = kids[i + 1].textContent ?? '';
    return o;
  };
  const top = doc.querySelector('plist > dict');
  if (top) {
    const kids = [...top.children];
    const ti = kids.findIndex((k) => k.tagName === 'key' && k.textContent === 'Tracks');
    const tracksDict = ti >= 0 ? kids[ti + 1] : null;
    if (tracksDict) {
      const all = new Map<string, Item>();
      for (const d of [...tracksDict.children].filter((k) => k.tagName === 'dict')) {
        const v = dictVals(d);
        if (v.Name) all.set(v['Track ID'], { title: v.Name, artist: v.Artist ?? v['Album Artist'] ?? '', durationMs: Number(v['Total Time']) || 0 });
      }
      // si es una lista exportada, el orden de la lista; si es la biblioteca entera, todas
      const pi = kids.findIndex((k) => k.tagName === 'key' && k.textContent === 'Playlists');
      const pl = pi >= 0 ? kids[pi + 1]?.querySelector(':scope > dict') : null;
      if (pl) {
        const pv = dictVals(pl);
        const ids = [...pl.querySelectorAll('array > dict > integer')].map((x) => x.textContent ?? '');
        const items = ids.map((id) => all.get(id)).filter((x): x is Item => !!x);
        if (items.length) return { name: pv.Name, items };
      }
      return { items: [...all.values()] };
    }
  }
  throw new Error('No reconozco ese archivo XML: vale XSPF o una lista exportada de iTunes / Música.');
}

