import { useState } from 'react';
import type { Player } from '../hooks/usePlayer';
import { library, favoritesStore, useStore } from '../lib/store';
import { fmtTime } from '../lib/format';
import { HeartIcon, HeartOutlineIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, ShuffleIcon, VolumeIcon } from './Icons';

export function PlayerBar({ player }: { player: Player }) {
  const { state, controls } = player;
  const t = state.current;
  const favs = useStore(favoritesStore);
  const fav = !!t && favs.some((f) => f.id === t.id);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? state.positionMs;
  const commit = () => {
    if (dragging != null) controls.seek(dragging);
    setDragging(null);
  };

  return (
    <footer className="player">
      <div className="now">
        {t ? (
          <>
            <img src={t.thumb} alt="" width={64} height={48} />
            <div className="now-text">
              <span className="track-name">{t.title}</span>
              <span className="track-artist">{t.artist}</span>
            </div>
            <button className={`icon-btn sm ${fav ? 'fav' : ''}`} onClick={() => library.toggleFav(t)} aria-label="Favorito">
              {fav ? <HeartIcon size={20} /> : <HeartOutlineIcon size={20} />}
            </button>
          </>
        ) : (
          <span className="muted">Nada sonando</span>
        )}
      </div>

      <div className="center">
        <div className="buttons">
          <button className={`icon-btn ${state.shuffle ? 'on' : ''}`} onClick={controls.toggleShuffle} aria-label="Aleatorio" aria-pressed={state.shuffle}>
            <ShuffleIcon size={20} />
          </button>
          <button className="icon-btn" onClick={controls.previous} aria-label="Anterior">
            <PrevIcon />
          </button>
          <button className="icon-btn play" onClick={controls.togglePlay} aria-label={state.isPlaying ? 'Pausa' : 'Reproducir'} disabled={!t}>
            {state.isPlaying ? <PauseIcon size={28} /> : <PlayIcon size={28} />}
          </button>
          <button className="icon-btn" onClick={controls.next} aria-label="Siguiente">
            <NextIcon />
          </button>
        </div>
        <div className="progress">
          <span>{fmtTime(shown)}</span>
          <input
            type="range"
            min={0}
            max={state.durationMs || 1}
            value={Math.min(shown, state.durationMs || 1)}
            disabled={!t}
            onChange={(e) => setDragging(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            aria-label="Posición"
          />
          <span>{fmtTime(state.durationMs)}</span>
        </div>
      </div>

      <div className="side">
        <label className="volume">
          <VolumeIcon size={20} />
          <input type="range" min={0} max={100} value={state.volume} onChange={(e) => controls.setVolume(Number(e.target.value))} aria-label="Volumen" />
        </label>
      </div>
    </footer>
  );
}
