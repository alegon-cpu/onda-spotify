import { useEffect, useState } from 'react';
import { catalog, fromDz, bigPicture, type DzAlbum, type DzArtist } from '../lib/deezer';
import type { Track } from '../lib/types';
import { Hero, Loading } from '../components/Hero';
import { TrackRows } from '../components/TrackRow';
import { Shelf, ArtistCard, AlbumCard } from '../components/Media';
import { savedArtistsStore, toggleSaved, useStore } from '../lib/store';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { useRouter } from '../hooks/useRouter';
import { PlayIcon, ShuffleIcon, RadioIcon } from '../components/Icons';
import { fmtNum } from '../lib/format';

export function ArtistView({ id }: { id: number }) {
  const [a, setA] = useState<DzArtist | null>(null);
  const [top, setTop] = useState<Track[]>([]);
  const [albums, setAlbums] = useState<DzAlbum[]>([]);
  const [related, setRelated] = useState<DzArtist[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = useStore(savedArtistsStore).some((x) => x.id === id);
  const { controls } = usePlayerCtx();
  const { go } = useRouter();

  useEffect(() => {
    setA(null);
    setError(null);
    catalog.artist(id).then(setA).catch((e: Error) => setError(e.message));
    catalog.artistTop(id, 10).then((t) => setTop(t.map((x) => fromDz(x)))).catch(() => {});
    catalog.artistAlbums(id).then(setAlbums).catch(() => {});
    catalog.related(id, 15).then(setRelated).catch(() => {});
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!a) return <Loading />;

  const discog = [...albums].sort((x, y) => ((y.release_date ?? '') > (x.release_date ?? '') ? 1 : -1));
  const albumsOnly = discog.filter((x) => x.record_type === 'album');
  const singles = discog.filter((x) => x.record_type !== 'album');

  return (
    <div className="page">
      <Hero image={bigPicture(a)} round kicker="Artista" title={a.name} meta={a.nb_fan ? `${fmtNum(a.nb_fan)} seguidores` : undefined}>
        <button className="big-play" onClick={() => controls.playList(top, 0, a.name)} aria-label="Reproducir" disabled={!top.length}>
          <PlayIcon size={28} />
        </button>
        <button className="round-btn" onClick={() => controls.playList([...top].sort(() => Math.random() - 0.5))} aria-label="Aleatorio">
          <ShuffleIcon size={20} />
        </button>
        <button className={`btn btn-outline ${saved ? 'on' : ''}`} onClick={() => toggleSaved.artist({ id: a.id, name: a.name, image: a.picture_big })}>
          {saved ? 'Siguiendo' : 'Seguir'}
        </button>
        <button className="btn btn-outline" onClick={() => go({ name: 'mix', key: `artist:${a.id}`, title: `Radio de ${a.name}` })}>
          <RadioIcon size={18} /> Radio
        </button>
      </Hero>

      <section className="block">
        <h2>Populares</h2>
        <TrackRows tracks={more ? top : top.slice(0, 5)} numbered showAlbum source={a.name} onPlay={(i) => controls.playList(top, i, a.name)} />
        {top.length > 5 && (
          <button className="link small" onClick={() => setMore((m) => !m)}>
            {more ? 'Ver menos' : 'Ver más'}
          </button>
        )}
      </section>

      {albumsOnly.length > 0 && (
        <Shelf title="Álbumes">
          {albumsOnly.map((x) => (
            <AlbumCard key={x.id} a={x} />
          ))}
        </Shelf>
      )}
      {singles.length > 0 && (
        <Shelf title="Sencillos y EP">
          {singles.map((x) => (
            <AlbumCard key={x.id} a={x} />
          ))}
        </Shelf>
      )}
      {related.length > 0 && (
        <Shelf title="A los fans también les gusta">
          {related.map((x) => (
            <ArtistCard key={x.id} a={x} />
          ))}
        </Shelf>
      )}
    </div>
  );
}
