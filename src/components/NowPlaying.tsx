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
import { ChevronDownIcon, HeartIcon, HeartOutlineIcon, MoreIcon, RadioIcon } from './Icons';
import { Seek, Transport, Volume } from './PlayerBar';
import { VideoSlot } from './VideoDock';
import { Visualizer, Eq } from './Visualizer';
import { TrackMenu } from './TrackRow';
import { Art } from './Art';
import { knownArt } from '../lib/artwork';
import { VersionsSheet } from './Versions';
import { versionsFor } from '../lib/youtube';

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
        <div
          key={`${trackKey(t)}-${i}`}
          className="q-row"
          onClick={() => {
            controls.jumpTo(i);
            onPick?.();
          }}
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
              controls.removeFromQueue(i);
            }}
            aria-label="Quitar de la cola"
          >
            ✕
          </button>
        </div>
      ))}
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
          <VideoSlot className="np-video" />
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
              <button className="chip" onClick={() => void controls.startRadio(t)}>
                <RadioIcon size={16} /> Radio de la canción
              </button>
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
