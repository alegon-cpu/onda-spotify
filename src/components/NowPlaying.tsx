import { useEffect, useMemo, useRef, useState } from 'react';
import { useSwipe } from '../hooks/useSwipe';
import { DeviceButton } from './Connect';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { useRouter } from '../hooks/useRouter';
import { dominantColor } from '../lib/color';
import { catalog, bigPicture, type DzArtist } from '../lib/deezer';
import { findArtistId } from '../lib/deezer';
import { favoritesStore, library, settingsStore, updateSettings, useStore } from '../lib/store';
import { LyricsView } from './LyricsView';
import { isMobile } from '../lib/device';
import { trackKey, type Track } from '../lib/types';
import { fmtNum } from '../lib/format';
import { ChevronDownIcon, HeartIcon, HeartOutlineIcon, MoreIcon } from './Icons';
import { Seek, Transport, Volume } from './PlayerBar';
import { VideoSlot } from './VideoDock';
import { Visualizer, Eq } from './Visualizer';
import { TrackMenu } from './TrackRow';
import { Art } from './Art';
import { knownArt } from '../lib/artwork';
import { VersionsSheet } from './Versions';
import { versionsFor } from '../lib/youtube';
import { setSleep, useSleep } from '../lib/sleepTimer';
import { appHidden } from '../lib/visibility';

/** Temporizador para dormir: para la música en X minutos o al acabar la canción. */
function SleepChip() {
  const sleep = useSleep();
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  // solo con el menú o el chip a la vista se refresca cada 30 s lo que queda
  useEffect(() => {
    if (sleep.kind !== 'at') return;
    const iv = window.setInterval(() => !appHidden() && tick((x) => x + 1), 30_000);
    return () => window.clearInterval(iv);
  }, [sleep.kind]);
  const label =
    sleep.kind === 'at' ? `Para en ${Math.max(1, Math.round((sleep.at - Date.now()) / 60_000))} min` : sleep.kind === 'track' ? 'Para al acabar esta' : 'Temporizador';
  const pick = (v: number | 'track' | 'off') => {
    setSleep(v);
    setOpen(false);
  };
  return (
    <span className="sleep-wrap">
      <button className={`chip ${sleep.kind !== 'off' ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        🌙 {label}
      </button>
      {open && (
        <div className="sleep-menu" role="menu">
          {[15, 30, 45, 60].map((m) => (
            <button key={m} role="menuitem" onClick={() => pick(m)}>
              En {m} minutos
            </button>
          ))}
          <button role="menuitem" onClick={() => pick('track')}>
            Al acabar esta canción
          </button>
          {sleep.kind !== 'off' && (
            <button role="menuitem" onClick={() => pick('off')}>
              Quitar temporizador
            </button>
          )}
        </div>
      )}
    </span>
  );
}

/** Vídeos descartados con «Esta no es» en esta sesión, para no volver a ofrecerlos. */
const rejected = new Map<string, Set<string>>();

function useTrackColor(t: Track | null) {
  const [c, setC] = useState('#2a1f4a');
  const { dynamicColor } = useStore(settingsStore);
  useEffect(() => {
    if (!t || !dynamicColor) return;
    let alive = true;
    void dominantColor(knownArt(t), t.artist).then((x) => alive && setC(x));
    return () => {
      alive = false;
    };
  }, [t?.cover, t?.thumb, t?.artist, dynamicColor]); // eslint-disable-line react-hooks/exhaustive-deps
  return dynamicColor ? c : 'var(--accent-dark)';
}

function useArtist(t: Track | null) {
  const [a, setA] = useState<DzArtist | null>(null);
  useEffect(() => {
    setA(null);
    if (!t) return;
    let alive = true;
    (async () => {
      const id = t.artistId ?? (await findArtistId(t.artist));
      if (id && alive) setA(await catalog.artist(id));
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [t?.artistId, t?.artist]); // eslint-disable-line react-hooks/exhaustive-deps
  return a;
}

export function QueueList({ onPick }: { onPick?: () => void }) {
  const { state, controls } = usePlayerCtx();
  const { autoplay } = useStore(settingsStore);
  const upNext = state.queue.map((t, i) => ({ t, i })).slice(state.index + 1);
  const cur = state.current;
  return (
    <div className="queue">
      {cur && (
        <>
          <h4>Sonando</h4>
          <div className="q-row active">
            <Art t={cur} eager />
            <div className="row-text">
              <span className="row-title">{cur.title}</span>
              <span className="row-artist">{cur.artist}</span>
            </div>
            <Eq playing={state.isPlaying} />
          </div>
        </>
      )}
      <h4>
        A continuación {state.source && <span className="muted small">· de {state.source}</span>}
      </h4>
      {!upNext.length && <p className="muted small">La cola está vacía. {autoplay ? 'Seguiremos con canciones parecidas.' : ''}</p>}
      {upNext.map(({ t, i }) => (
        <QueueRow
          key={`${trackKey(t)}-${i}`}
          t={t}
          i={i}
          first={state.index + 1}
          last={state.queue.length - 1}
          onPick={() => {
            controls.jumpTo(i);
            onPick?.();
          }}
          onRemove={() => controls.removeFromQueue(i)}
          onMove={(to) => controls.moveInQueue(i, to)}
        />
      ))}
    </div>
  );
}

/**
 * Una canción de «A continuación»: se arrastra por el asa (≡) para cambiarla de sitio y se
 * desliza hacia la izquierda para quitarla. Solo escucha el dedo mientras se toca: no gasta nada.
 */
function QueueRow(props: { t: Track; i: number; first: number; last: number; onPick: () => void; onRemove: () => void; onMove: (to: number) => void }) {
  const { t, i, first, last, onPick, onRemove, onMove } = props;
  const [dy, setDy] = useState(0);
  const [dx, setDx] = useState(0);
  const g = useRef<{ x: number; y: number; h: number; mode: 'drag' | 'swipe' | null; id: number } | null>(null);
  const moved = useRef(false);
  const down = (mode: 'drag' | 'swipe') => (e: React.PointerEvent<HTMLElement>) => {
    if (mode === 'swipe' && e.pointerType === 'mouse') return;
    const row = (e.currentTarget.closest('.q-row') as HTMLElement | null) ?? e.currentTarget;
    g.current = { x: e.clientX, y: e.clientY, h: row.offsetHeight || 56, mode, id: e.pointerId };
    moved.current = false;
    if (mode === 'drag') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (s.mode === 'drag') {
      moved.current = true;
      setDy(my);
    } else if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) {
      moved.current = true;
      setDx(Math.min(0, mx));
    }
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId) return;
    if (s.mode === 'drag') {
      const to = Math.max(first, Math.min(last, i + Math.round(dy / s.h)));
      setDy(0);
      if (to !== i) onMove(to);
    } else {
      if (dx < -110) onRemove();
      setDx(0);
    }
  };
  const style = dy ? { transform: `translateY(${dy}px)`, zIndex: 2, position: 'relative' as const } : dx ? { transform: `translateX(${dx}px)`, opacity: Math.max(0.3, 1 + dx / 220) } : undefined;
  return (
    <div
      className={`q-row ${dy ? 'dragging' : ''}`}
      style={style}
      onClick={() => !moved.current && onPick()}
      onPointerDown={down('swipe')}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <Art t={t} px={144} />
      <div className="row-text">
        <span className="row-title">{t.title}</span>
        <span className="row-artist">{t.artist}</span>
      </div>
      <button
        className="icon-btn sm"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        aria-label="Quitar de la cola"
      >
        ✕
      </button>
      <span
        className="q-handle"
        role="button"
        aria-label="Arrastra para cambiar de sitio"
        title="Arrastra para cambiar de sitio"
        onPointerDown={down('drag')}
        onClick={(e) => e.stopPropagation()}
      >
        ≡
      </span>
    </div>
  );
}

function ArtistBlurb({ a }: { a: DzArtist }) {
  const { go } = useRouter();
  return (
    <button className="artist-blurb" onClick={() => go({ name: 'artist', id: a.id })} style={{ backgroundImage: `url(${bigPicture(a)})` }}>
      <span className="blurb-label">Sobre el artista</span>
      <span className="blurb-name">{a.name}</span>
      {a.nb_fan ? <span className="blurb-sub">{fmtNum(a.nb_fan)} seguidores · {a.nb_album ?? 0} álbumes</span> : null}
    </button>
  );
}

/** Panel lateral derecho (ordenador). */
export function NowPlayingPanel({ onClose }: { onClose: () => void }) {
  const { state } = usePlayerCtx();
  const t = state.current;
  const color = useTrackColor(t);
  const artist = useArtist(t);
  const { panelView } = useStore(settingsStore);
  if (!t) return null;
  const lyrics = panelView === 'lyrics';
  return (
    <aside className={`np-panel ${lyrics ? 'with-lyrics' : ''}`} style={{ ['--np' as string]: color }}>
      <header>
        <div className="seg small-seg" role="tablist" aria-label="Qué ver en el panel">
          <button role="tab" aria-selected={!lyrics} className={!lyrics ? 'on' : ''} onClick={() => updateSettings({ panelView: 'queue' })}>
            A continuación
          </button>
          <button role="tab" aria-selected={lyrics} className={lyrics ? 'on' : ''} onClick={() => updateSettings({ panelView: 'lyrics' })}>
            Letra
          </button>
        </div>
        <button className="icon-btn sm" onClick={onClose} aria-label="Cerrar panel">
          ✕
        </button>
      </header>
      {lyrics ? (
        <div className="np-panel-lyrics">
          <div className="np-panel-title row-title-small">
            <h3>{t.title}</h3>
            <p className="muted">{t.artist}</p>
          </div>
          <LyricsView />
        </div>
      ) : (
        <div className="np-panel-scroll">
          <VideoSlot className="panel-video" />
          <Visualizer bars={32} height={40} className="panel-viz" />
          <div className="np-panel-title">
            <h3>{t.title}</h3>
            <p className="muted">{t.artist}</p>
          </div>
          {artist && <ArtistBlurb a={artist} />}
          <QueueList />
        </div>
      )}
    </aside>
  );
}

/** Pantalla completa "Reproduciendo" (móvil y ordenador). */
export function NowPlayingScreen({ onClose }: { onClose: () => void }) {
  const { state, controls } = usePlayerCtx();
  const t = state.current;
  const color = useTrackColor(t);
  const artist = useArtist(t);
  const favs = useStore(favoritesStore);
  const { go } = useRouter();
  const [tab, setTab] = useState<'np' | 'lyrics' | 'queue' | 'about'>('np');
  const [menu, setMenu] = useState(false);
  const [versions, setVersions] = useState(false);
  const [notMsg, setNotMsg] = useState('');
  const screenRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const swipe = useMemo(() => ({ next: () => controls.next(), prev: () => controls.previous(), close: onClose }), [controls, onClose]);
  useSwipe(screenRef, stageRef, swipe);
  /** «Esta no es»: salta directamente a la siguiente versión buscada, sin abrir la lista. */
  const notThis = async () => {
    if (!t) return;
    const k = trackKey(t);
    const no = rejected.get(k) ?? new Set<string>();
    rejected.set(k, no);
    if (t.id) no.add(t.id);
    setNotMsg('Buscando otra versión…');
    try {
      const next = (await versionsFor(t, 8)).find((v) => !no.has(v.id));
      if (next) {
        controls.pickVersion(next.id);
        setNotMsg(`Puesta: ${next.title}`);
      } else {
        setNotMsg('No hay más versiones: prueba a elegir una a mano.');
        setVersions(true);
      }
    } catch {
      setNotMsg('No se ha podido buscar otra versión.');
    }
    window.setTimeout(() => setNotMsg(''), 4000);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  if (!t) return null;
  const fav = favs.some((f) => trackKey(f) === trackKey(t));

  return (
    <div ref={screenRef} className="np-screen" style={{ ['--np' as string]: color }} role="dialog" aria-label="Reproduciendo">
      <div className="np-bg" style={{ backgroundImage: `url(${knownArt(t)})` }} />
      <VideoSlot backdrop />
      <div className="np-aura" aria-hidden="true">
        <span className="aura a" />
        <span className="aura b" />
        <span className="aura c" />
      </div>
      <header className="np-head">
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar">
          <ChevronDownIcon size={28} />
        </button>
        <div className="np-head-text">
          <span className="small muted">REPRODUCIENDO DESDE</span>
          <strong className="ellipsis">{state.source || 'Tu cola'}</strong>
        </div>
        <DeviceButton />
        <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Más opciones">
          <MoreIcon size={24} />
        </button>
      </header>

      <div className="np-tabs">
        {(
          [
            ['np', 'Canción'],
            ['lyrics', 'Letra'],
            ['queue', 'A continuación'],
            ['about', 'Artista'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      <div className="np-body">
        <div ref={stageRef} className={`np-stage ${tab === 'np' ? '' : 'mini'}`}>
          <VideoSlot className="np-video" full />
          {state.loading && <div className="np-loading"><span className="spinner" /> Buscando la canción…</div>}
        </div>

        {tab === 'np' && (
          <>
            {isMobile ? (
              // En el móvil, unas barras que se mueven solo con CSS (casi no gastan): el visualizador grande, solo en PC
              <div className={`np-pulse ${state.isPlaying ? 'on' : ''}`} aria-hidden="true">
                {Array.from({ length: 28 }, (_, i) => (
                  <i key={i} />
                ))}
              </div>
            ) : (
              <Visualizer bars={96} height={280} hero className="np-viz" />
            )}
            <div className="np-meta">
              <div className="np-titles">
                <h2>{t.title}</h2>
                <button
                  className="link"
                  onClick={() => {
                    if (!t.artistId) return;
                    onClose();
                    go({ name: 'artist', id: t.artistId });
                  }}
                >
                  {t.artist}
                </button>
              </div>
              <button className={`icon-btn heart ${fav ? 'fav' : ''}`} onClick={() => library.toggleFav(t)} aria-label="Favorito">
                {fav ? <HeartIcon size={28} /> : <HeartOutlineIcon size={28} />}
              </button>
            </div>
            <Seek />
            <Transport big />
            <Volume big />
            <div className="np-extra">
              <VideoChip />
              <SleepChip />
              {t.albumId && (
                <button
                  className="chip"
                  onClick={() => {
                    onClose();
                    go({ name: 'album', id: t.albumId! });
                  }}
                >
                  💿 {t.album}
                </button>
              )}
              <button className="chip" onClick={() => setVersions(true)} title="Si no suena la canción de verdad, elige otra versión">
                🔁 Cambiar versión
              </button>
              <button className="chip" onClick={() => void notThis()} disabled={notMsg === 'Buscando otra versión…'} title="No es la canción de verdad: pon la siguiente versión">
                🚫 Esta no es
              </button>
            </div>
            {notMsg && (
              <p className="muted small np-note" role="status">
                {notMsg}
              </p>
            )}
          </>
        )}
        {tab === 'lyrics' && <LyricsView className="np-lyrics" />}
        {tab === 'queue' && <QueueList />}
        {tab === 'about' && (artist ? <ArtistBlurb a={artist} /> : <p className="muted">Sin información del artista.</p>)}
      </div>
      {tab !== 'np' && (
        <div className="np-foot">
          <Seek compact />
          <Transport />
        </div>
      )}
      {menu && <TrackMenu t={t} onClose={() => setMenu(false)} />}
      {versions && <VersionsSheet onClose={() => setVersions(false)} />}
    </div>
  );
}

const VIDEO_MODES = [
  ['nunca', 'Nunca'],
  ['grande', 'En grande'],
  ['siempre', 'Siempre'],
] as const;
/** Vídeo de fondo: cambia entre Nunca, En grande y Siempre (lo mismo que en Ajustes) */
function VideoChip() {
  const s = useStore(settingsStore);
  const mode = s.videoMode ?? 'nunca';
  const i = VIDEO_MODES.findIndex(([v]) => v === mode);
  const next = VIDEO_MODES[(i + 1) % VIDEO_MODES.length];
  return (
    <button
      className={`chip ${mode !== 'nunca' ? 'on' : ''}`}
      onClick={() => updateSettings({ videoMode: next[0] })}
      aria-label={`Vídeo de fondo: ${VIDEO_MODES[i][1]}. Pulsa para cambiar a ${next[1]}`}
      title="Vídeo de fondo detrás de la portada"
    >
      🎬 Vídeo: {VIDEO_MODES[i][1]}
    </button>
  );
}
