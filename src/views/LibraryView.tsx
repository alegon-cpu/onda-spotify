import { useEffect, useState } from 'react';
import { api, type Playlist, type Track } from '../lib/api';
import { cover } from '../lib/format';
import { TrackList } from '../components/TrackList';
import type { Playback } from '../hooks/usePlayback';

type Open = { kind: 'liked' } | { kind: 'playlist'; p: Playlist } | null;

export function LibraryView({ pb }: { pb: Playback }) {
  const [lists, setLists] = useState<Playlist[] | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.myPlaylists().then((r) => setLists(r.items.filter(Boolean))).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setTracks(null);
    if (!open) return;
    const req =
      open.kind === 'liked'
        ? api.savedTracks().then((r) => r.items.map((i) => i.track))
        : api.playlistTracks(open.p.id).then((r) => r.items.map((i) => i.track).filter((t): t is Track => !!t?.uri));
    req.then(setTracks).catch((e) => setError(e.message));
  }, [open]);

  if (open) {
    const title = open.kind === 'liked' ? 'Tus me gusta' : open.p.name;
    return (
      <section>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(null)}>
          ← Biblioteca
        </button>
        <h2>{title}</h2>
        {!tracks && <p className="muted">Cargando…</p>}
        {tracks && (
          <TrackList
            tracks={tracks}
            currentUri={pb.state?.item?.uri}
            onPlay={(t, i) =>
              open.kind === 'playlist'
                ? void pb.controls.playTracks([], open.p.uri, t.uri)
                : void pb.controls.playTracks(tracks.slice(i).map((x) => x.uri))
            }
          />
        )}
      </section>
    );
  }

  return (
    <section>
      <h2>Biblioteca</h2>
      {error && <p className="error">{error}</p>}
      <ul className="grid">
        <li>
          <button className="card" onClick={() => setOpen({ kind: 'liked' })}>
            <div className="card-img liked">♥</div>
            <span className="track-name">Tus me gusta</span>
          </button>
        </li>
        {lists?.map((p) => (
          <li key={p.id}>
            <button className="card" onClick={() => setOpen({ kind: 'playlist', p })}>
              {cover(p.images) ? <img className="card-img" src={cover(p.images)} alt="" loading="lazy" /> : <div className="card-img" />}
              <span className="track-name">{p.name}</span>
              <span className="track-artist">{p.owner.display_name}</span>
            </button>
          </li>
        ))}
      </ul>
      {!lists && !error && <p className="muted">Cargando…</p>}
    </section>
  );
}
