import { useEffect, useState } from 'react';
import { catalog, fromDz, type DzAlbum } from '../lib/deezer';
import { Hero, Loading } from '../components/Hero';
import { TrackRows } from '../components/TrackRow';
import { savedAlbumsStore, toggleSaved, useStore } from '../lib/store';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { useRouter } from '../hooks/useRouter';
import { HeartIcon, HeartOutlineIcon, PlayIcon, ShuffleIcon } from '../components/Icons';
import { fmtTime } from '../lib/format';

export function AlbumView({ id }: { id: number }) {
  const [al, setAl] = useState<DzAlbum | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = useStore(savedAlbumsStore).some((x) => x.id === id);
  const { controls } = usePlayerCtx();
  const { go } = useRouter();

  useEffect(() => {
    setAl(null);
    catalog.album(id).then(setAl).catch((e: Error) => setError(e.message));
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!al) return <Loading />;
  const tracks = (al.tracks?.data ?? []).map((t) => fromDz(t, al));
  const total = tracks.reduce((s, t) => s + t.durationMs, 0);
  const kind = al.record_type === 'single' ? 'Sencillo' : al.record_type === 'ep' ? 'EP' : 'Álbum';

  return (
    <div className="page">
      <Hero
        image={al.cover_xl || al.cover_big}
        kicker={kind}
        title={al.title}
        meta={
          <>
            {al.artist && (
              <button className="link strong" onClick={() => go({ name: 'artist', id: al.artist!.id })}>
                {al.artist.name}
              </button>
            )}
            {al.release_date && <span> · {al.release_date.slice(0, 4)}</span>}
            <span>
              {' '}
              · {tracks.length} canciones, {fmtTime(total)}
            </span>
          </>
        }
      >
        <button className="big-play" onClick={() => controls.playList(tracks, 0, al.title)} aria-label="Reproducir">
          <PlayIcon size={28} />
        </button>
        <button className="round-btn" onClick={() => controls.playList([...tracks].sort(() => Math.random() - 0.5))} aria-label="Aleatorio">
          <ShuffleIcon size={20} />
        </button>
        <button
          className={`round-btn ${saved ? 'fav' : ''}`}
          onClick={() => toggleSaved.album({ id: al.id, title: al.title, artist: al.artist?.name ?? '', cover: al.cover_big })}
          aria-label={saved ? 'Quitar de tu biblioteca' : 'Guardar en tu biblioteca'}
        >
          {saved ? <HeartIcon size={22} /> : <HeartOutlineIcon size={22} />}
        </button>
      </Hero>
      <section className="block">
        <TrackRows tracks={tracks} numbered hideArt showAlbum={false} source={al.title} />
      </section>
    </div>
  );
}
