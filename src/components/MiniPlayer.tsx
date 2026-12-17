import { usePlayerCtx } from '../hooks/usePlayerContext';
import { desktop } from '../lib/device';
import { favoritesStore, library, useStore } from '../lib/store';
import { trackKey } from '../lib/types';
import { Art } from './Art';
import { WinButtons } from './WinButtons';
import { ExpandIcon, HeartIcon, HeartOutlineIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon } from './Icons';

/**
 * Mini reproductor de la app de PC: una ventana pequeña siempre encima con lo justo. El resto de
 * Onda sigue montado (escondido, sin dibujarse) para que la música no se corte.
 */
export function MiniPlayer() {
  const { state, controls } = usePlayerCtx();
  const t = state.current;
  const favs = useStore(favoritesStore);
  const fav = !!t && favs.some((x) => trackKey(x) === trackKey(t));
  return (
    <div className="mini-player">
      <div className="mini-drag">
        <span className="mini-title">{t ? `${t.title} · ${t.artist}` : 'Onda'}</span>
        <WinButtons max={false} />
      </div>
      <div className="mini-row">
        {t ? <Art t={t} eager px={144} /> : <span className="mini-art-empty">♪</span>}
        <button className="icon-btn" onClick={controls.previous} aria-label="Anterior" disabled={!t}>
          <PrevIcon size={22} />
        </button>
        <button className="icon-btn play" onClick={controls.togglePlay} aria-label={state.isPlaying ? 'Pausa' : 'Reproducir'} disabled={!t}>
          {state.isPlaying ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
        </button>
        <button className="icon-btn" onClick={() => void controls.next()} aria-label="Siguiente" disabled={!t}>
          <NextIcon size={22} />
        </button>
        <span className="spacer" />
        {t && (
          <button className={`icon-btn sm heart ${fav ? 'fav' : ''}`} onClick={() => library.toggleFav(t)} aria-label="Favorito">
            {fav ? <HeartIcon size={18} /> : <HeartOutlineIcon size={18} />}
          </button>
        )}
        <button className="icon-btn sm" onClick={() => desktop?.setMini?.(false)} aria-label="Volver a la ventana grande" title="Volver a la ventana grande">
          <ExpandIcon size={16} />
        </button>
      </div>
    </div>
  );
}
