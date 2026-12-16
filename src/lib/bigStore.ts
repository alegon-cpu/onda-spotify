// Almacén para datos grandes (el historial de escuchas): vive en IndexedDB, que no tiene el límite de
// ~5 MB del almacenamiento normal (al llenarse, las escuchas nuevas dejaban de guardarse sin avisar).
// En memoria funciona igual que createStore (get/set/subscribe), pero se guarda en disco agrupando
// los cambios cada pocos segundos, sin reescribirlo todo en cada canción.

type Listener = () => void;

const DB = 'onda';
const OS = 'kv';
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(OS);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function idbGet<T>(key: string): Promise<T | undefined> {
  const d = await db();
  return new Promise((res, rej) => {
    const q = d.transaction(OS, 'readonly').objectStore(OS).get(key);
    q.onsuccess = () => res(q.result as T | undefined);
    q.onerror = () => rej(q.error);
  });
}
async function idbPut(key: string, v: unknown) {
  const d = await db();
  return new Promise<void>((res, rej) => {
    const t = d.transaction(OS, 'readwrite');
    t.objectStore(OS).put(v, key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

/**
 * @param merge al terminar de leer del disco, junta lo guardado con lo que se haya añadido mientras
 *   (p. ej. una escucha nada más abrir)
 */
export function createBigStore<T>(key: string, initial: T, merge: (stored: T, current: T) => T) {
  let value: T = initial;
  let loaded = false;
  let dirty = false;
  let useIdb = typeof indexedDB !== 'undefined';
  const listeners = new Set<Listener>();
  const notify = () => listeners.forEach((l) => l());

  const writeLegacy = () => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* lleno */
    }
  };
  const save = () => {
    if (!dirty || !loaded) return;
    dirty = false;
    if (!useIdb) return writeLegacy();
    idbPut(key, value).catch(() => {
      // IndexedDB no va (modo privado raro…): como antes
      useIdb = false;
      writeLegacy();
    });
  };
  let timer = 0;
  const saveSoon = () => {
    dirty = true;
    clearTimeout(timer);
    timer = window.setTimeout(save, 3000);
  };
  // al salir o esconder la app, se guarda ya
  const flush = () => {
    clearTimeout(timer);
    save();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.hidden && flush());

  const ready: Promise<void> = (async () => {
    // lo que hubiera en el almacenamiento de antes se pasa a IndexedDB una vez
    let legacy: T | undefined;
    try {
      const raw = localStorage.getItem(key);
      if (raw) legacy = JSON.parse(raw) as T;
    } catch {
      /* corrupto */
    }
    let stored: T | undefined;
    if (useIdb) {
      try {
        stored = await idbGet<T>(key);
      } catch {
        useIdb = false;
      }
    }
    const base = stored ?? legacy;
    if (base !== undefined) value = merge(base, value);
    loaded = true;
    if (useIdb && legacy !== undefined) {
      // primero se guarda en IndexedDB y solo si ha ido bien se borra lo de antes (libera sitio)
      try {
        await idbPut(key, value);
        dirty = false;
        localStorage.removeItem(key);
      } catch {
        useIdb = false;
      }
    } else if (dirty) save();
    notify();
  })();

  return {
    get: () => value,
    set(next: T | ((prev: T) => T)) {
      value = typeof next === 'function' ? (next as (p: T) => T)(value) : next;
      saveSoon();
      notify();
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** se resuelve al terminar de leer lo guardado */
    ready,
    isLoaded: () => loaded,
  };
}

/** Escribe directamente en el disco y espera a que acabe (para la mudanza de datos). */
export async function putBig(key: string, value: unknown) {
  await idbPut(key, value);
}
