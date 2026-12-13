import { useState } from 'react';
import { askText } from './AskText';
import { favoritesStore, library, playlistsStore, useStore } from '../lib/store';
import { art, trackKey, type Track } from '../lib/types';
import { fmtTime } from '../lib/format';
import { useRouter } from '../hooks/useRouter';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { HeartIcon, HeartOutlineIcon, MoreIcon } from './Icons';
import { Eq } from './Visualizer';
import { Art } from './Art';
import { coolTrack, warmTrack } from '../lib/youtube';

interface Props {
  tracks: Track[];
  /** al pulsar: por defecto reproduce la lista desde esa canción */
  onPlay?: (index: number) => void;
  numbered?: boolean;
  showAlbum?: boolean;
  hideArt?: boolean;
  onRemove?: (t: Track, index: number) => void;
  removeLabel?: string;
  source?: string;
}

export function TrackRows({ tracks, onPlay, numbered, showAlbum = true, hideArt, onRemove, removeLabel, source = '' }: Props) {
  const { state, controls } = usePlayerCtx();
  const favs = useStore(favoritesStore);
  const { go } = useRouter();
  const [menu, setMenu] = useState<{ t: Track; i: number } | null>(null);
  const curKey = state.current ? trackKey(state.current) : '';
  const favKeys = new Set(favs.map(trackKey));

  return (
    <>
      <ol className={`rows ${hideArt ? 'no-art' : ''}`}>
        {tracks.map((t, i) => {
          const k = trackKey(t);
          const isCur = k === curKey;
          const fav = favKeys.has(k);
          return (
            <li
              key={`${k}-${i}`}
              className={`row ${isCur ? 'active' : ''}`}
              onClick={() => (isCur ? controls.togglePlay() : onPlay ? onPlay(i) : controls.playList(tracks, i, source))}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ t, i });
              }}
              onPointerEnter={(e) => e.pointerType === 'mouse' && warmTrack(t)}
              onPointerLeave={coolTrack}
            >
              <span className="row-n">{isCur ? <Eq playing={state.isPlaying && !state.loading} /> : numbered ? i + 1 : null}</span>
              {!hideArt && <Art t={t} className="row-art" />}
              <span className="row-text">
                <span className="row-title">{t.title}</span>
                <span
                  className="row-artist link"
                  onClick={(e) => {
                    if (!t.artistId) return;
                    e.stopPropagation();
                    go({ name: 'artist', id: t.artistId });
                  }}
                >
                  {t.artist}
                </span>
              </span>
              {showAlbum && (
                <span
                  className="row-album link"
                  onClick={(e) => {
                    if (!t.albumId) return;
                    e.stopPropagation();
                    go({ name: 'album', id: t.albumId });
                  }}
                >
                  {t.album ?? ''}
                </span>
              )}
              <button
                className={`icon-btn sm heart ${fav ? 'fav' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  library.toggleFav(t);
                }}
                aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
              >
                {fav ? <HeartIcon size={18} /> : <HeartOutlineIcon size={18} />}
              </button>
              <span className="row-time">{t.durationMs ? fmtTime(t.durationMs) : ''}</span>
              <button
                className="icon-btn sm"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu({ t, i });
                }}
                aria-label="Más opciones"
              >
                <MoreIcon size={18} />
              </button>
            </li>
          );
        })}
      </ol>
      {menu && (
        <TrackMenu
          t={menu.t}
          onClose={() => setMenu(null)}
          onRemove={onRemove ? () => onRemove(menu.t, menu.i) : undefined}
          removeLabel={removeLabel}
        />
      )}
    </>
  );
}

export function TrackMenu({ t, onClose, onRemove, removeLabel = 'Quitar de esta lista' }: { t: Track; onClose: () => void; onRemove?: () => void; removeLabel?: string }) {
  const { controls } = usePlayerCtx();
  const playlists = useStore(playlistsStore);
  const favs = useStore(favoritesStore);
  const { go } = useRouter();
  const [picking, setPicking] = useState(false);
  const fav = favs.some((f) => trackKey(f) === trackKey(t));
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Opciones de la canción">
        <div className="sheet-track">
          <Art t={t} eager />
          <div className="row-text">
            <span className="row-title">{t.title}</span>
            <span className="row-artist">{t.artist}</span>
          </div>
        </div>
        {!picking ? (
          <>
            <button className="menu-item" onClick={act(() => library.toggleFav(t))}>
              {fav ? '💔 Quitar de favoritos' : '♥ Añadir a favoritos'}
            </button>
            <button className="menu-item" onClick={() => setPicking(true)}>
              ＋ Añadir a una lista…
            </button>
            <button className="menu-item" onClick={act(() => controls.addToQueue(t))}>
              ⤴ Reproducir a continuación
            </button>
            <button className="menu-item" onClick={act(() => controls.appendToQueue(t))}>
              ☰ Añadir a la cola
            </button>
            <button className="menu-item" onClick={act(() => void controls.startRadio(t))}>
              📻 Iniciar radio de esta canción
            </button>
            {t.artistId && (
              <button className="menu-item" onClick={act(() => go({ name: 'artist', id: t.artistId! }))}>
                👤 Ir al artista
              </button>
            )}
            {t.albumId && (
              <button className="menu-item" onClick={act(() => go({ name: 'album', id: t.albumId! }))}>
                💿 Ir al álbum
              </button>
            )}
            <a
              className="menu-item"
              href={t.id ? `https://music.youtube.com/watch?v=${t.id}` : `https://music.youtube.com/search?q=${encodeURIComponent(`${t.artist} ${t.title}`)}`}
              target="_blank"
              rel="noreferrer"
              onClick={onClose}
            >
              ↗ Abrir en YouTube Music
            </a>
            <button
              className="menu-item"
              onClick={act(() => {
                const text = `${t.title} — ${t.artist}`;
                if (navigator.share) void navigator.share({ title: text, text, url: t.id ? `https://youtu.be/${t.id}` : undefined }).catch(() => {});
                else void navigator.clipboard?.writeText(text);
              })}
            >
              ⇪ Compartir
            </button>
            {onRemove && (
              <button className="menu-item danger" onClick={act(onRemove)}>
                ✕ {removeLabel}
              </button>
            )}
          </>
        ) : (
          <>
            <button
              className="menu-item"
              onClick={act(() => {
                void askText({ title: 'Nueva lista', value: `Mi lista ${playlists.length + 1}`, ok: 'Crear' }).then((name) => name && library.createPlaylist(name, t));
              })}
            >
              ＋ Nueva lista…
            </button>
            {playlists.map((p) => (
              <button key={p.id} className="menu-item" onClick={act(() => library.addToPlaylist(p.id, t))}>
                {p.name} <span className="muted small">· {p.tracks.length}</span>
              </button>
            ))}
          </>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
