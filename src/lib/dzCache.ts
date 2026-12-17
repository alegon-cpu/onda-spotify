// Caché del catálogo que dura entre sesiones (en el aparato, IndexedDB). Fichas de artistas, álbumes
// y canciones casi no cambian: antes se volvían a pedir cada vez que se abría Onda (solo se guardaban
// mientras estaba abierta). Ahora se reutilizan días o semanas: menos datos, menos batería y las
// pantallas salen antes. Si IndexedDB no está, no pasa nada: se pide a internet como siempre.

const DAY = 86_400_000;
const MAX = 500;

/** Cuánto vale guardado cada tipo de dato (0: no se guarda entre sesiones). */
export function keepFor(path: string): number {
  if (/^\/(album|track)\/\d+$/.test(path)) return 30 * DAY;
  if (/^\/artist\/\d+$/.test(path)) return 7 * DAY;
  if (/^\/artist\/\d+\/(top|related|albums)\b/.test(path)) return 3 * DAY; // pueden salir canciones nuevas
  return 0;
}

let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      const r = indexedDB.open('onda-cache', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('dz');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch {
      res(null);
    }
  });
  return dbp;
}

export async function cacheGet<T>(path: string): Promise<T | undefined> {
  const keep = keepFor(path);
  const d = keep ? await db() : null;
  if (!d) return undefined;
  return new Promise((res) => {
    try {
      const r = d.transaction('dz').objectStore('dz').get(path);
      r.onsuccess = () => {
        const v = r.result as { at: number; data: T } | undefined;
        res(v && Date.now() - v.at < keep ? v.data : undefined);
      };
      r.onerror = () => res(undefined);
    } catch {
      res(undefined);
    }
  });
}

let writes = 0;
export async function cachePut(path: string, data: unknown) {
  if (!keepFor(path)) return;
  const d = await db();
  if (!d) return;
  try {
    d.transaction('dz', 'readwrite').objectStore('dz').put({ at: Date.now(), data }, path);
  } catch {
    return;
  }
  // de vez en cuando se quitan las más viejas para que no crezca sin fin
  if (++writes % 50 === 1) void prune(d);
}

function prune(d: IDBDatabase) {
  try {
    const store = d.transaction('dz', 'readwrite').objectStore('dz');
    const all: { k: IDBValidKey; at: number }[] = [];
    const cur = store.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (c) {
        all.push({ k: c.key, at: (c.value as { at: number }).at });
        return c.continue();
      }
      if (all.length <= MAX) return;
      all.sort((a, b) => a.at - b.at);
      for (const x of all.slice(0, all.length - MAX)) store.delete(x.k);
    };
  } catch {
    /* nada */
  }
}
