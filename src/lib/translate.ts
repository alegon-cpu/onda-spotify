// Letras en otros alfabetos: pasarlas a letras normales (romaji en japonés) y traducirlas al español.
// Usa el traductor web de Google (gratis y sin cuenta). Lo ya pedido se guarda en memoria.
const BASE = 'https://translate.googleapis.com/translate_a';
// separador que el romanizador respeta (los saltos de línea los junta todos)
const SEP = ' ⏎ ';

const OTHER = /[぀-ヿ㐀-鿿가-힯Ѐ-ӿ؀-ۿ฀-๿֐-׿]/g;
/**
 * ¿Hay texto en japonés, chino, coreano, cirílico, árabe, tailandés…? Hace falta una parte
 * apreciable: algunas letras en inglés traen alguna «е» cirílica camuflada.
 */
export function needsRomaji(text: string) {
  const other = text.match(OTHER)?.length ?? 0;
  if (!other) return false;
  const letters = text.match(/\p{L}/gu)?.length ?? 1;
  return other >= 2 && other / letters >= 0.08;
}

const cache = new Map<string, Promise<string[] | null>>();

async function post(path: string, params: string, body: URLSearchParams) {
  const r = await fetch(`${BASE}/${path}?client=gtx&${params}`, { method: 'POST', body });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Trozos de líneas que caben en una petición. */
function chunks(lines: string[], maxChars: number) {
  const out: string[][] = [];
  let cur: string[] = [];
  let n = 0;
  for (const l of lines) {
    if (cur.length && n + l.length > maxChars) {
      out.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(l);
    n += l.length + SEP.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Cada línea en letras normales (las que ya lo están se quedan igual). */
export function romanize(lines: string[]): Promise<string[] | null> {
  const key = `rm|${lines.join('\n')}`;
  if (!cache.has(key))
    cache.set(
      key,
      (async () => {
        const out = [...lines];
        const todo = [...new Set(lines.filter((l) => l.search(OTHER) >= 0))];
        const map = new Map<string, string>();
        for (const part of chunks(todo, 1800)) {
          const body = new URLSearchParams({ q: part.join(SEP) });
          const j = (await post('single', 'sl=auto&tl=es&dt=rm', body)) as unknown[][];
          const rm = String((j?.[0]?.at(-1) as unknown[] | undefined)?.[3] ?? '');
          const got = rm.split('⏎').map((s) => s.trim());
          if (got.length !== part.length) {
            // no ha respetado el separador: línea a línea (más lento, pero sale bien)
            for (const l of part) {
              const one = (await post('single', 'sl=auto&tl=es&dt=rm', new URLSearchParams({ q: l }))) as unknown[][];
              map.set(l, String((one?.[0]?.at(-1) as unknown[] | undefined)?.[3] ?? l));
            }
          } else part.forEach((l, i) => map.set(l, got[i] || l));
        }
        return out.map((l) => map.get(l) ?? l);
      })().catch(() => {
        cache.delete(key);
        return null;
      }),
    );
  return cache.get(key)!;
}

/** Cada línea traducida al español ('' en las que ya están en español o vacías). */
export function translate(lines: string[], to = 'es'): Promise<string[] | null> {
  const key = `tr|${to}|${lines.join('\n')}`;
  if (!cache.has(key))
    cache.set(
      key,
      (async () => {
        const todo = [...new Set(lines.filter((l) => l.trim()))];
        const map = new Map<string, string>();
        for (const part of chunks(todo, 4000)) {
          const body = new URLSearchParams();
          part.forEach((l) => body.append('q', l));
          const j = (await post('t', `sl=auto&tl=${to}`, body)) as unknown;
          // normalmente [["texto","idioma"], …]; a veces, con una sola línea, ["texto","idioma"]
          const arr = j as unknown[];
          const list = part.length > 1 || Array.isArray(arr[0]) ? arr : [arr];
          part.forEach((l, i) => {
            const it = list[i];
            const [text, lang] = Array.isArray(it) ? [String(it[0] ?? ''), String(it[1] ?? '')] : [String(it ?? ''), ''];
            map.set(l, lang === to || text.trim().toLowerCase() === l.trim().toLowerCase() ? '' : text);
          });
        }
        return lines.map((l) => map.get(l) ?? '');
      })().catch(() => {
        cache.delete(key);
        return null;
      }),
    );
  return cache.get(key)!;
}
