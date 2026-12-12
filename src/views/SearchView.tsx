import { useEffect, useState } from 'react';
import { searchTracks, getApiKey, videoIdFromUrl } from '../lib/youtube';
import { settingsStore, useStore } from '../lib/store';
import type { Track } from '../lib/types';
import { TrackList } from '../components/TrackList';
import { ApiKeySetup } from '../components/ApiKeySetup';
import type { Player } from '../hooks/usePlayer';

export function SearchView({ player }: { player: Player }) {
  useStore(settingsStore); // re-render al guardar la API key
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasKey = !!getApiKey();

  // Solo se busca al pulsar Enter: cada búsqueda gasta cupo diario.
  useEffect(() => {
    if (!submitted.trim() || !hasKey) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    searchTracks(submitted)
      .then((r) => !cancelled && setTracks(r))
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [submitted, hasKey]);

  if (!hasKey) return <ApiKeySetup />;

  return (
    <section>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(q);
        }}
      >
        <input
          className="search"
          type="search"
          placeholder="Canción, artista o enlace de YouTube…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (videoIdFromUrl(e.target.value)) setSubmitted(e.target.value);
          }}
          enterKeyHint="search"
        />
      </form>
      {loading && <p className="muted">Buscando…</p>}
      {error && <p className="error">{error}</p>}
      {!submitted && <p className="muted">Escribe y pulsa Enter. También puedes pegar un enlace de YouTube Music.</p>}
      {submitted && !loading && !error && tracks.length === 0 && <p className="muted">Sin resultados.</p>}
      <TrackList
        tracks={tracks}
        currentId={player.state.current?.id}
        onPlay={(i) => player.controls.playList(tracks, i)}
        onQueue={player.controls.addToQueue}
      />
    </section>
  );
}
