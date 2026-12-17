import { useEffect, useRef, useState } from 'react';
import { detectSource, importFile, importFrom, type Imported, type Source } from '../lib/importer';
import { library, playlistsStore } from '../lib/store';
import { useRouter } from '../hooks/useRouter';

const OPEN = 'onda:open-import';
/** Abre la ventana de importar desde cualquier sitio. */
export const openImport = () => window.dispatchEvent(new Event(OPEN));

const LABEL: Record<Source, string> = {
  spotify: 'Lista de Spotify',
  apple: 'Lista de Apple Music',
  youtube: 'Lista de YouTube / YouTube Music',
  deezer: 'Lista de Deezer',
  short: 'Enlace de compartir de Deezer o Spotify',
  text: 'Lista de canciones',
};

export function ImportDialog() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [error, setError] = useState('');
  /** mantenerla al día con la original */
  const [keep, setKeep] = useState(true);
  const { go } = useRouter();
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const on = () => {
      setOpen(true);
      setError('');
      setInput('');
      setProgress([0, 0]);
    };
    window.addEventListener(OPEN, on);
    return () => window.removeEventListener(OPEN, on);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => field.current?.focus(), 50);
  }, [open]);

  if (!open) return null;
  const source = detectSource(input);
  const close = () => !busy && setOpen(false);

  const run = async (file?: File) => {
    setBusy(true);
    setError('');
    try {
      const onProgress = (done: number, total: number) => setProgress([done, total]);
      const r: Imported = file ? await importFile(file, onProgress) : await importFrom(input, onProgress);
      const names = playlistsStore.get().map((p) => p.name);
      let name = r.name;
      for (let i = 2; names.includes(name); i++) name = `${r.name} (${i})`;
      const p = library.createPlaylist(name);
      const now = Date.now();
      const tracks = r.tracks.map((t) => ({ ...t, addedAt: now }));
      const link = !file && keep && r.link ? { url: r.url ?? input.trim(), source: r.link, syncedAt: now, ...(r.partial ? { partial: true } : {}) } : undefined;
      playlistsStore.set((ps) => ps.map((x) => (x.id === p.id ? { ...x, tracks, ...(link ? { link } : {}) } : x)));
      setOpen(false);
      go({ name: 'playlist', id: p.id });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet import" role="dialog" aria-label="Importar lista" onClick={(e) => e.stopPropagation()}>
        <h3>Importar una lista</h3>
        <p className="muted small">
          Pega el enlace de una lista pública de Spotify, Apple Music, YouTube Music, YouTube o Deezer (también el de «Compartir»
          de sus apps), o las canciones que copies en la app de Spotify del ordenador (clic en una, Ctrl+A y Ctrl+C): así entra la lista entera, aunque pase de 100. Vale pegar
          canciones, una por línea, como <i>Artista - Canción</i>, o abrir un archivo de lista.
        </p>
        <textarea
          ref={field}
          className="import-field"
          rows={input.includes('\n') ? 8 : 3}
          placeholder="https://open.spotify.com/playlist/…"
          value={input}
          disabled={busy}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && source && source !== 'text') {
              e.preventDefault();
              void run();
            }
          }}
        />
        <div className="import-status">
          {busy ? (
            <span className="muted small">
              {progress[1] ? `Buscando canciones… ${progress[0]} de ${progress[1]}` : progress[0] ? `Leyendo la lista… ${progress[0]} canciones` : 'Leyendo la lista…'}
            </span>
          ) : error ? (
            <span className="error small" role="alert">
              {error}
            </span>
          ) : input.trim() ? (
            <span className={source ? 'pill ok' : 'pill'}>{source ? LABEL[source] : 'Enlace no compatible'}</span>
          ) : null}
          {busy && progress[1] > 0 && (
            <span className="import-bar">
              <span style={{ width: `${(progress[0] / progress[1]) * 100}%` }} />
            </span>
          )}
        </div>
        {source && source !== 'text' && (
          <label className="import-keep">
            <input type="checkbox" checked={keep} disabled={busy} onChange={(e) => setKeep(e.target.checked)} />
            <span>
              <b>Mantenerla al día</b>
              <span className="muted small">Si cambian la lista original, aquí se añaden y quitan las mismas canciones solas.</span>
            </span>
          </label>
        )}
        <input
          ref={picker}
          type="file"
          hidden
          accept=".csv,.tsv,.txt,.m3u,.m3u8,.xspf,.xml,text/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void run(f);
          }}
        />
        <div className="btn-row end">
          <button className="btn btn-ghost import-file" onClick={() => picker.current?.click()} disabled={busy}>
            Abrir archivo…
          </button>
          <button className="btn btn-ghost" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button className="btn btn-primary" onClick={() => void run()} disabled={busy || !source}>
            {busy ? 'Importando…' : 'Importar'}
          </button>
        </div>
        <p className="muted small note">
          De Spotify se leen como mucho 100 canciones por lista y de Apple Music las primeras. Las listas privadas y tus "Me gusta"
          no se pueden leer: hazlas públicas un momento o copia las canciones a una lista pública.
          <br />
          <b>Desde Tidal, Amazon Music, SoundCloud y otras apps:</b> exporta la lista a un archivo CSV (con la propia app o con
          herramientas gratuitas como TuneMyMusic o Soundiiz) y ábrelo con «Abrir archivo…». También valen listas M3U, XSPF y
          las exportadas de iTunes / Música.
        </p>
      </div>
    </div>
  );
}
