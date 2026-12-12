import { useEffect, useState } from 'react';
import { api, type Track } from '../lib/api';
import { TrackList } from '../components/TrackList';
import type { Playback } from '../hooks/usePlayback';

export function SearchView({ pb }: { pb: Playback }) {
  const [q, setQ] = useState('');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!q.trim()) {
      setTracks([]);
      return;
    }
    const id = window.setTimeout(() => {
      setLoading(true);
      api
        .search(q)
        .then((r) => setTracks(r.tracks.items.filter(Boolean)))
        .catch(() => setTracks([]))
        .finally(() => setLoading(false));
    }, 350);
    return () => window.clearTimeout(id);
  }, [q]);

  return (
    <section>
      <input
        className="search"
        type="search"
        placeholder="Canciones, artistas…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        enterKeyHint="search"
        autoFocus
      />
      {loading && <p className="muted">Buscando…</p>}
      {!q && <p className="muted">Busca algo para empezar.</p>}
      <TrackList
        tracks={tracks}
        currentUri={pb.state?.item?.uri}
        onPlay={(_t, i) => void pb.controls.playTracks(tracks.slice(i).map((x) => x.uri))}
      />
    </section>
  );
}
