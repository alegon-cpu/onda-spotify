import { useEffect, useState } from 'react';
import type { Playback } from '../hooks/usePlayback';
import { artists, cover, fmtTime } from '../lib/format';
import { DevicesIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, VolumeIcon } from './Icons';

export function PlayerBar({ pb, onDevices }: { pb: Playback; onDevices: () => void }) {
  const { state, controls } = pb;
  const item = state?.item;
  const [now, setNow] = useState(Date.now());
  const [dragging, setDragging] = useState<number | null>(null);

  useEffect(() => {
    if (!state?.is_playing) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [state?.is_playing]);

  const progress = item
    ? Math.min(item.duration_ms, (state?.progress_ms ?? 0) + (state?.is_playing ? now - state.timestamp : 0))
    : 0;
  const shown = dragging ?? progress;

  return (
    <footer className="player">
      <div className="now">
        {item ? (
          <>
            <img src={cover(item.album.images, true)} alt="" width={52} height={52} />
            <div className="now-text">
              <span className="track-name">{item.name}</span>
              <span className="track-artist">{artists(item.artists)}</span>
            </div>
          </>
        ) : (
          <span className="muted">Nada sonando</span>
        )}
      </div>

      <div className="center">
        <div className="buttons">
          <button className="icon-btn" onClick={() => void controls.previous()} aria-label="Anterior">
            <PrevIcon />
          </button>
          <button className="icon-btn play" onClick={() => void controls.togglePlay()} aria-label={state?.is_playing ? 'Pausa' : 'Reproducir'}>
            {state?.is_playing ? <PauseIcon size={28} /> : <PlayIcon size={28} />}
          </button>
          <button className="icon-btn" onClick={() => void controls.next()} aria-label="Siguiente">
            <NextIcon />
          </button>
        </div>
        <div className="progress">
          <span>{fmtTime(shown)}</span>
          <input
            type="range"
            min={0}
            max={item?.duration_ms ?? 1}
            value={shown}
            disabled={!item}
            onChange={(e) => setDragging(Number(e.target.value))}
            onPointerUp={() => {
              if (dragging != null) void controls.seek(dragging);
              setDragging(null);
            }}
            onKeyUp={() => {
              if (dragging != null) void controls.seek(dragging);
              setDragging(null);
            }}
            aria-label="Posición"
          />
          <span>{fmtTime(item?.duration_ms ?? 0)}</span>
        </div>
      </div>

      <div className="side">
        <button className="device-btn" onClick={onDevices} title="Elegir dispositivo">
          <DevicesIcon size={20} />
          <span>{state?.device?.name ?? 'Dispositivos'}</span>
        </button>
        <label className="volume">
          <VolumeIcon size={20} />
          <input
            type="range"
            min={0}
            max={100}
            value={state?.device?.volume_percent ?? 80}
            onChange={(e) => void controls.setVolume(Number(e.target.value))}
            aria-label="Volumen"
          />
        </label>
      </div>
    </footer>
  );
}
