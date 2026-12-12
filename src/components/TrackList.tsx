import { useState } from 'react';
import { library, playlistsStore, useStore, favoritesStore } from '../lib/store';
import type { Track } from '../lib/types';
import { fmtTime } from '../lib/format';
import { HeartIcon, HeartOutlineIcon, PlusIcon } from './Icons';

interface Props {
  tracks: Track[];
  currentId?: string;
  onPlay: (index: number) => void;
  onRemove?: (t: Track) => void;
  onQueue?: (t: Track) => void;
}

export function TrackList({ tracks, currentId, onPlay, onRemove, onQueue }: Props) {
  const favs = useStore(favoritesStore);
  const [menuFor, setMenuFor] = useState<Track | null>(null);
  return (
    <>
      <ul className="tracks">
        {tracks.map((t, i) => {
          const fav = favs.some((f) => f.id === t.id);
          return (
            <li key={`${t.id}-${i}`} className={`track ${t.id === currentId ? 'active' : ''}`}>
              <button className="track-main" onClick={() => onPlay(i)}>
                <img src={t.thumb} alt="" loading="lazy" width={56} height={42} />
                <span className="track-text">
                  <span className="track-name">{t.title}</span>
                  <span className="track-artist">{t.artist}</span>
                </span>
                <span className="track-time">{t.durationMs ? fmtTime(t.durationMs) : ''}</span>
              </button>
              <button className={`icon-btn sm ${fav ? 'fav' : ''}`} onClick={() => library.toggleFav(t)} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}>
                {fav ? <HeartIcon size={18} /> : <HeartOutlineIcon size={18} />}
              </button>
              <button className="icon-btn sm" onClick={() => setMenuFor(t)} aria-label="Más opciones">
                <PlusIcon size={18} />
              </button>
            </li>
          );
        })}
      </ul>
      {menuFor && (
        <TrackMenu
          track={menuFor}
          onClose={() => setMenuFor(null)}
          onRemove={onRemove}
          onQueue={onQueue}
        />
      )}
    </>
  );
}

function TrackMenu({ track, onClose, onRemove, onQueue }: { track: Track; onClose: () => void; onRemove?: (t: Track) => void; onQueue?: (t: Track) => void }) {
  const playlists = useStore(playlistsStore);
  const done = () => onClose();
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Opciones de la canción">
        <h3 className="ellipsis">{track.title}</h3>
        <p className="muted small">{track.artist}</p>
        {onQueue && (
          <button className="menu-item" onClick={() => (onQueue(track), done())}>
            ▶ Reproducir a continuación
          </button>
        )}
        <h4>Añadir a una lista</h4>
        <button
          className="menu-item"
          onClick={() => {
            const name = window.prompt('Nombre de la nueva lista');
            if (name?.trim()) library.createPlaylist(name.trim(), track);
            done();
          }}
        >
          ＋ Nueva lista…
        </button>
        {playlists.map((p) => (
          <button key={p.id} className="menu-item" onClick={() => (library.addToPlaylist(p.id, track), done())}>
            {p.name} <span className="muted small">· {p.tracks.length}</span>
          </button>
        ))}
        {onRemove && (
          <button className="menu-item danger" onClick={() => (onRemove(track), done())}>
            Quitar de esta lista
          </button>
        )}
        <a className="menu-item" href={`https://music.youtube.com/watch?v=${track.id}`} target="_blank" rel="noreferrer">
          Abrir en YouTube Music ↗
        </a>
        <button className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
