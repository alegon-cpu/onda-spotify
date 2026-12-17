import { useRef, type ReactNode } from 'react';
import type { DzAlbum, DzArtist } from '../lib/deezer';
import { bigPicture } from '../lib/deezer';
import { sizedArt } from '../lib/artwork';
import type { Mix } from '../lib/recs';
import { trackKey, type Track } from '../lib/types';
import { useRouter } from '../hooks/useRouter';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { buildMix } from '../lib/recs';
import { PauseIcon, PlayIcon } from './Icons';
import { Eq } from './Visualizer';
import { Art } from './Art';
import { pressable } from '../lib/a11y';

export function Shelf({ title, subtitle, children, action }: { title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <section className="shelf">
      <header className="shelf-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="muted small">{subtitle}</p>}
        </div>
        {action}
        <div className="shelf-arrows">
          <button className="round-btn" onClick={() => scroll(-1)} aria-label="Anterior">
            ‹
          </button>
          <button className="round-btn" onClick={() => scroll(1)} aria-label="Siguiente">
            ›
          </button>
        </div>
      </header>
      <div className="shelf-row" ref={ref}>
        {children}
      </div>
    </section>
  );
}

function PlayFab({ onClick, playing }: { onClick: (e: React.MouseEvent) => void; playing?: boolean }) {
  return (
    <span
      role="button"
      tabIndex={0}
      className={`play-fab ${playing ? 'show' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      onKeyDown={(e) => e.key === 'Enter' && onClick(e as unknown as React.MouseEvent)}
      aria-label={playing ? 'Pausa' : 'Reproducir'}
    >
      {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
    </span>
  );
}

export function TrackCard({ t, list, index, source = '' }: { t: Track; list: Track[]; index: number; source?: string }) {
  const { state, controls } = usePlayerCtx();
  const { go } = useRouter();
  const isCur = !!state.current && trackKey(state.current) === trackKey(t);
  return (
    <div className="card" {...pressable(`${t.title}, de ${t.artist}`)} onClick={() => (isCur ? controls.togglePlay() : controls.playList(list, index, source))}>
      <div className="card-art">
        <Art t={t} px={320} />
        <PlayFab playing={isCur && state.isPlaying} onClick={() => (isCur ? controls.togglePlay() : controls.playList(list, index, source))} />
        {isCur && <span className="card-eq"><Eq playing={state.isPlaying} /></span>}
      </div>
      <span className="card-title">{t.title}</span>
      <span
        className="card-sub link"
        onClick={(e) => {
          if (!t.artistId) return;
          e.stopPropagation();
          go({ name: 'artist', id: t.artistId });
        }}
      >
        {t.artist}
      </span>
    </div>
  );
}

export function ArtistCard({ a }: { a: DzArtist }) {
  const { go } = useRouter();
  return (
    <div className="card artist" {...pressable(a.name)} onClick={() => go({ name: 'artist', id: a.id })}>
      <div className="card-art round">
        <img src={sizedArt(a.picture_big || a.picture_medium, 320)} alt="" loading="lazy" decoding="async" />
      </div>
      <span className="card-title">{a.name}</span>
      <span className="card-sub">Artista</span>
    </div>
  );
}

export function AlbumCard({ a }: { a: DzAlbum }) {
  const { go } = useRouter();
  const year = a.release_date?.slice(0, 4);
  return (
    <div className="card" {...pressable(a.title)} onClick={() => go({ name: 'album', id: a.id })}>
      <div className="card-art">
        <img src={sizedArt(a.cover_big || a.cover_medium, 320)} alt="" loading="lazy" decoding="async" />
      </div>
      <span className="card-title">{a.title}</span>
      <span className="card-sub">
        {[year, a.artist?.name].filter(Boolean).join(' · ') || 'Álbum'}
      </span>
    </div>
  );
}

export function MixCover({ mix, size = 'md' }: { mix: Pick<Mix, 'title' | 'image' | 'hue'>; size?: 'md' | 'lg' }) {
  return (
    <div className={`mix-cover ${size}`} style={{ ['--h' as string]: mix.hue }}>
      {mix.image && <img src={mix.image} alt="" loading="lazy" />}
      <span className="mix-badge">{mix.image ? 'MIX' : '✦'}</span>
      <span className="mix-name">{mix.title.replace(/^Mix de /, '')}</span>
    </div>
  );
}

export function MixCard({ mix }: { mix: Mix }) {
  const { go } = useRouter();
  const { controls } = usePlayerCtx();
  return (
    <div className="card" {...pressable(mix.title)} onClick={() => go({ name: 'mix', key: mix.key, title: mix.title })}>
      <div className="card-art">
        <MixCover mix={mix} />
        <PlayFab onClick={async () => controls.playList(await buildMix(mix.key), 0, mix.title)} />
      </div>
      <span className="card-title">{mix.title}</span>
      <span className="card-sub two-lines">{mix.subtitle}</span>
    </div>
  );
}

export { bigPicture };
