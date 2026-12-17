import { useState } from 'react';
import { DeviceButton } from './Connect';
import { library, favoritesStore, useStore } from '../lib/store';
import { fmtTime } from '../lib/format';
import { trackKey } from '../lib/types';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { MAX_VOLUME, usePosition } from '../hooks/usePlayer';
import { useRouter } from '../hooks/useRouter';
import { HeartIcon, HeartOutlineIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, QueueIcon, RepeatIcon, ShuffleIcon, VolumeIcon, ExpandIcon, MiniPlayerIcon } from './Icons';
import { desktop } from '../lib/device';
import { Visualizer } from './Visualizer';
import { Art } from './Art';
import { pressable } from '../lib/a11y';

export function Seek({ compact }: { compact?: boolean }) {
  const { state, controls } = usePlayerCtx();
  const [dragging, setDragging] = useState<number | null>(null);
  const pos = usePosition();
  const shown = dragging ?? pos;
  const max = state.durationMs || 1;
  const commit = () => {
    if (dragging != null) controls.seek(dragging);
    setDragging(null);
  };
  return (
    <div className={`progress ${compact ? 'compact' : ''}`}>
      <span>{fmtTime(shown)}</span>
      <input
        type="range"
        min={0}
        max={max}
        value={Math.min(shown, max)}
        disabled={!state.current}
        style={{ ['--p' as string]: `${(Math.min(shown, max) / max) * 100}%` }}
        onChange={(e) => setDragging(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        aria-label="Posición"
      />
      <span>{fmtTime(state.durationMs)}</span>
    </div>
  );
}

/** Barrita de progreso del móvil (solo se redibuja ella al avanzar). */
function MiniProgress({ duration }: { duration: number }) {
  const pos = usePosition();
  const pct = duration ? Math.min(100, (pos / duration) * 100) : 0;
  return <div className="mini-progress" style={{ width: `${pct}%` }} />;
}

export function Transport({ big }: { big?: boolean }) {
  const { state, controls } = usePlayerCtx();
  const t = state.current;
  return (
    <div className={`buttons ${big ? 'big' : ''}`}>
      <button className={`icon-btn ${state.shuffle ? 'on' : ''}`} onClick={controls.toggleShuffle} aria-label="Aleatorio" aria-pressed={state.shuffle}>
        <ShuffleIcon size={20} />
      </button>
      <button className="icon-btn" onClick={controls.previous} aria-label="Anterior">
        <PrevIcon size={big ? 34 : 24} />
      </button>
      <button className={`icon-btn play ${state.loading ? 'loading' : ''}`} onClick={controls.togglePlay} aria-label={state.isPlaying ? 'Pausa' : 'Reproducir'} disabled={!t}>
        {state.isPlaying ? <PauseIcon size={big ? 36 : 26} /> : <PlayIcon size={big ? 36 : 26} />}
      </button>
      <button className="icon-btn" onClick={() => void controls.next()} aria-label="Siguiente">
        <NextIcon size={big ? 34 : 24} />
      </button>
      <button
        className={`icon-btn ${state.repeat !== 'off' ? 'on' : ''}`}
        onClick={controls.cycleRepeat}
        aria-label={state.repeat === 'one' ? 'Repetir una' : state.repeat === 'all' ? 'Repetir todo' : 'Sin repetir'}
      >
        <RepeatIcon size={20} />
        {state.repeat === 'one' && <span className="dot1">1</span>}
      </button>
    </div>
  );
}

/** Volumen: hasta 200 % en las apps de PC y Android (por encima del 100 % se pinta en naranja). */
export function Volume({ big = false }: { big?: boolean }) {
  const { state, controls } = usePlayerCtx();
  const [last, setLast] = useState(70);
  const v = state.volume;
  return (
    <label className={`volume ${big ? 'volume-big' : ''}`}>
      <button
        className="icon-btn sm"
        onClick={() => {
          if (v) setLast(v);
          controls.setVolume(v ? 0 : last || 70);
        }}
        aria-label={v ? 'Silenciar' : 'Quitar silencio'}
      >
        <VolumeIcon size={20} />
      </button>
      <input
        type="range"
        min={0}
        max={MAX_VOLUME}
        value={v}
        title={`${v} %`}
        className={v > 100 ? 'boost' : ''}
        style={{ ['--p' as string]: `${(v / MAX_VOLUME) * 100}%` }}
        onChange={(e) => controls.setVolume(Number(e.target.value))}
        aria-label="Volumen"
      />
      {big && <span className={`volume-pct ${v > 100 ? 'boost' : ''}`}>{v} %</span>}
    </label>
  );
}

export function PlayerBar({ onOpen, panelOpen, onTogglePanel }: { onOpen: () => void; panelOpen: boolean; onTogglePanel: () => void }) {
  const { state, controls } = usePlayerCtx();
  const t = state.current;
  const favs = useStore(favoritesStore);
  const { go } = useRouter();
  const fav = !!t && favs.some((f) => trackKey(f) === trackKey(t));
  if (!t) return null;

  return (
    <footer className="player">
      <MiniProgress duration={state.durationMs} />
      <div className="now" {...pressable(`Abrir Reproduciendo: ${t.title}, de ${t.artist}`)} onClick={onOpen}>
        <Art t={t} eager px={144} className={state.isPlaying ? 'spin-glow' : ''} />
        <div className="now-text">
          <span className="track-name">{t.title}</span>
          <span
            className="track-artist link"
            onClick={(e) => {
              if (!t.artistId) return;
              e.stopPropagation();
              go({ name: 'artist', id: t.artistId });
            }}
          >
            {state.loading ? 'Buscando en YouTube…' : t.artist}
          </span>
        </div>
        <button
          className={`icon-btn sm heart ${fav ? 'fav' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            library.toggleFav(t);
          }}
          aria-label="Favorito"
        >
          {fav ? <HeartIcon size={20} /> : <HeartOutlineIcon size={20} />}
        </button>
        <DeviceButton className="mobile-only" />
        <button
          className="icon-btn mobile-only"
          onClick={(e) => {
            e.stopPropagation();
            controls.togglePlay();
          }}
          aria-label={state.isPlaying ? 'Pausa' : 'Reproducir'}
        >
          {state.isPlaying ? <PauseIcon size={28} /> : <PlayIcon size={28} />}
        </button>
      </div>

      <div className="center desktop-only">
        <Transport />
        <Seek />
      </div>

      <div className="side desktop-only">
        <Visualizer bars={14} height={28} className="mini-viz" />
        <DeviceButton />
        <button className={`icon-btn ${panelOpen ? 'on' : ''}`} onClick={onTogglePanel} aria-label="Panel Reproduciendo" title="Reproduciendo y cola">
          <QueueIcon size={20} />
        </button>
        <Volume />
        {desktop?.setMini && (
          <button className="icon-btn" onClick={() => desktop!.setMini!(true)} aria-label="Mini reproductor" title="Mini reproductor (ventana pequeña encima de todo)">
            <MiniPlayerIcon size={18} />
          </button>
        )}
        <button className="icon-btn" onClick={onOpen} aria-label="Pantalla completa" title="Pantalla Reproduciendo (F)">
          <ExpandIcon size={18} />
        </button>
      </div>
    </footer>
  );
}
