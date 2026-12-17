// Juntar cambios de varias personas en una lista compartida (sin depender del navegador: se prueba en tests/).
// (sin importar types.ts, para que Node lo pruebe tal cual: misma clave que trackKey)
type Track = { id: string; dz?: number; title: string; artist: string };
const trackKey = (t: Track) => (t.dz ? `dz:${t.dz}` : t.id ? `yt:${t.id}` : `q:${t.artist}|${t.title}`.toLowerCase());

/** Junta tres versiones: lo de la nube + lo que añadiste aquí − lo que quitaste aquí (desde base). */
export function merge3<T extends Track>(remote: T[], local: T[], base: string[] | undefined): T[] {
  if (!base) return local;
  const b = new Set(base);
  const localKeys = new Set(local.map(trackKey));
  const removed = new Set([...b].filter((k) => !localKeys.has(k)));
  const out = remote.filter((t) => !removed.has(trackKey(t)));
  const have = new Set(out.map(trackKey));
  for (const t of local) {
    const k = trackKey(t);
    if (!b.has(k) && !have.has(k)) {
      out.push(t);
      have.add(k);
    }
  }
  return out;
}

