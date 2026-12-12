// Páginas de listas: mixes, favoritos y listas propias.
import { useEffect, useState } from 'react';
import { buildMix, cachedHome, hueOf } from '../lib/recs';
import { favoritesStore, library, playlistsStore, useStore } from '../lib/store';
import { art, trackKey, type Track } from '../lib/types';
import { Hero, Loading } from '../components/Hero';
import { TrackRows } from '../components/TrackRow';
import { MixCover } from '../components/Media';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { useRouter } from '../hooks/useRouter';
import { HeartIcon, PlayIcon, ShuffleIcon } from '../components/Icons';
import { fmtTime } from '../lib/format';

function Actions({ tracks, source, children }: { tracks: Track[]; source: string; children?: React.ReactNode }) {
  const { controls } = usePlayerCtx();
  return (
    <>
      <button className="big-play" onClick={() => controls.playList(tracks, 0, source)} disabled={!tracks.length} aria-label="Reproducir">
        <PlayIcon size={28} />
      </button>
      <button className="round-btn" onClick={() => controls.playList([...tracks].sort(() => Math.random() - 0.5), 0, source)} disabled={!tracks.length} aria-label="Aleatorio">
        <ShuffleIcon size={20} />
      </button>
      {children}
    </>
  );
}

const duration = (ts: Track[]) => {
  const ms = ts.reduce((s, t) => s + t.durationMs, 0);
  return ms ? `, ${fmtTime(ms)}` : '';
};

export function MixView({ mixKey, title }: { mixKey: string; title?: string }) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const home = cachedHome();
  const meta = home?.flatMap((s) => (s.kind === 'mixes' ? s.items : [])).find((m) => m.key === mixKey);
  const name = title ?? meta?.title ?? 'Mix';

  useEffect(() => {
    setTracks(null);
    buildMix(mixKey).then(setTracks).catch((e: Error) => setError(e.message));
  }, [mixKey]);

  const isGenre = mixKey.startsWith('genre:') || mixKey === 'chart';
  return (
    <div className="page">
      <Hero
        imageNode={<MixCover mix={{ title: name, image: meta?.image, hue: meta?.hue ?? hueOf(name) }} size="lg" />}
        image={meta?.image}
        seed={name}
        kicker={isGenre ? 'Selección' : 'Mix personalizado'}
        title={name}
        meta={meta?.subtitle ?? (tracks ? `${tracks.length} canciones${duration(tracks)}` : '')}
      >
        <Actions tracks={tracks ?? []} source={name} />
      </Hero>
      {error && <p className="error">{error}</p>}
      {!tracks && !error && <Loading label="Preparando tu mix…" />}
      {tracks && (
        <section className="block">
          <TrackRows tracks={tracks} numbered source={name} />
        </section>
      )}
    </div>
  );
}

export function LikedView() {
  const favs = useStore(favoritesStore);
  return (
    <div className="page">
      <Hero
        imageNode={
          <div className="liked-cover">
            <HeartIcon size={64} />
          </div>
        }
        seed="favoritos"
        kicker="Lista"
        title="Tus favoritos"
        meta={`${favs.length} canciones${duration(favs)}`}
      >
        <Actions tracks={favs} source="Tus favoritos" />
      </Hero>
      {!favs.length && <p className="muted block">Pulsa ♥ en cualquier canción para guardarla aquí.</p>}
      <section className="block">
        <TrackRows tracks={favs} numbered source="Tus favoritos" onRemove={(t) => library.toggleFav(t)} removeLabel="Quitar de favoritos" />
      </section>
    </div>
  );
}

export function PlaylistView({ id }: { id: string }) {
  const lists = useStore(playlistsStore);
  const { back } = useRouter();
  const p = lists.find((x) => x.id === id);
  if (!p) return <p className="muted">Esta lista ya no existe.</p>;
  const covers = p.tracks.slice(0, 4).map(art);
  return (
    <div className="page">
      <Hero
        image={covers[0]}
        seed={p.name}
        imageNode={
          <div className={`mosaic ${covers.length >= 4 ? 'four' : ''}`} style={{ ['--h' as string]: hueOf(p.name) }}>
            {(covers.length >= 4 ? covers : covers.slice(0, 1)).map((c, i) => (
              <img key={i} src={c} alt="" />
            ))}
            {!covers.length && <span className="mosaic-empty">♪</span>}
          </div>
        }
        kicker="Lista"
        title={p.name}
        meta={`${p.tracks.length} canciones${duration(p.tracks)} · creada el ${new Date(p.createdAt).toLocaleDateString('es-ES')}`}
      >
        <Actions tracks={p.tracks} source={p.name}>
          <button
            className="btn btn-outline"
            onClick={() => {
              const n = window.prompt('Nuevo nombre', p.name);
              if (n?.trim()) library.renamePlaylist(p.id, n.trim());
            }}
          >
            Renombrar
          </button>
          <button
            className="btn btn-outline"
            onClick={() => {
              if (window.confirm(`¿Borrar la lista "${p.name}"?`)) {
                library.deletePlaylist(p.id);
                back();
              }
            }}
          >
            Borrar
          </button>
        </Actions>
      </Hero>
      {!p.tracks.length && <p className="muted block">Lista vacía. Añade canciones desde el menú ⋯ de cualquier canción.</p>}
      <section className="block">
        <TrackRows tracks={p.tracks} numbered source={p.name} onRemove={(t) => library.removeFromPlaylist(p.id, trackKey(t))} />
      </section>
    </div>
  );
}
