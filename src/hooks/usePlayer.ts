import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { library, settingsStore } from '../lib/store';
import { knownVideo, markBlocked, nextCandidate, pinnedVideo, pinVideo, resolveTrack, unpin } from '../lib/youtube';
import { radioFor } from '../lib/recs';
import { registerSleepPause, sleepAtTrackEnd } from '../lib/sleepTimer';
import { catalog } from '../lib/deezer';
import { trackKey, type Track } from '../lib/types';
import { appAtLeast, isAndroid, isDesktopApp, isMobile, isNativeApp } from '../lib/device';
import { appHidden, onVisibility } from '../lib/visibility';
import { onDataSaverChange, savingData } from '../lib/dataSaver';
import { loadYouTubeApi, YT_STATE, type YTPlayer } from '../lib/ytPlayer';
import { resumeAt as longResume, savePos } from '../lib/resume';
import { onVideoVisible, videoVisible } from '../components/VideoDock';

/**
 * ¿Hay que buscarle (o volver a buscarle) el vídeo? Las canciones del catálogo guardadas en listas,
 * favoritos o la cola pueden llevar un vídeo de una búsqueda antigua (a veces equivocado): vale
 * el de la búsqueda actual, que si ya está hecha sale al momento y sin gastar nada.
 */
const needsVideo = (t: Track) => !t.id || ((!!t.dz || !!pinnedVideo(t)) && knownVideo(t) !== t.id);

const COUNT_AFTER_MS = 30_000; // una escucha cuenta a partir de 30 s
/**
 * En las apps de PC y Android el volumen llega al 200 % (se amplifica dentro del reproductor).
 * En el navegador no se puede: YouTube no deja tocar su sonido desde fuera.
 */
const canBoost = isDesktopApp || (isNativeApp && isAndroid && appAtLeast('1.8.0'));
export const MAX_VOLUME = canBoost ? 200 : 100;
/** El ecualizador va en los scripts de sonido de las apps (2.2.0 o más nueva) */
export const canEq = (isDesktopApp || (isNativeApp && isAndroid)) && appAtLeast('2.2.0');

/**
 * Posición de la canción. Va aparte del resto del estado para que, mientras suena, solo se
 * vuelvan a dibujar la barra de tiempo y la letra (y no toda la app dos veces por segundo).
 */
let posMs = 0;
const posListeners = new Set<() => void>();
export const position = {
  get: () => posMs,
  set(v: number) {
    if (v === posMs) return;
    posMs = v;
    posListeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    posListeners.add(l);
    return () => void posListeners.delete(l);
  },
};
export const usePosition = () => useSyncExternalStore(position.subscribe, position.get);

/** Lo que sonaba al cerrar (cola, canción y segundo) para seguir al volver a abrir. */
const SESSION_KEY = 'onda.session';
interface SavedSession {
  queue: Track[];
  index: number;
  pos: number;
  source: string;
}
function readSession(): SavedSession | null {
  try {
    const v = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as SavedSession | null;
    if (!v || !Array.isArray(v.queue) || !v.queue[v.index]) return null;
    return v;
  } catch {
    return null;
  }
}

export interface PlayerState {
  queue: Track[];
  index: number;
  current: Track | null;
  isPlaying: boolean;
  durationMs: number;
  volume: number;
  shuffle: boolean;
  ready: boolean;
  loading: boolean;
  error: string | null;
  /** pulsaciones por minuto (para el visualizador) */
  bpm: number;
  repeat: 'off' | 'all' | 'one';
  source: string;
}

function shuffled<T>(a: T[]) {
  const c = a.slice();
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

export function usePlayer(hostId: string) {
  const playerRef = useRef<YTPlayer | null>(null);
  const [saved] = useState(readSession);
  const [queue, setQueue] = useState<Track[]>(() => saved?.queue ?? []);
  const [index, setIndex] = useState(() => saved?.index ?? -1);
  /** canción recuperada que aún no se ha cargado en el reproductor: empieza en este segundo */
  const resumeAt = useRef<number | null>(saved ? saved.pos : null);
  /** vídeo que ya se reintentó tras un fallo puntual (error 5) */
  const retried = useRef("");
  /** Última "Cambiar versión": para volver a la de antes si la nueva no se deja poner. */
  const picked = useRef<{ key: string; from: string; to: string; at: number; prevPin: string } | null>(null);
  const [isPlaying, setPlaying] = useState(false);
  const [durationMs, setDur] = useState(() => (saved ? saved.queue[saved.index].durationMs : 0));
  const [volume, setVol] = useState(() => Math.min(MAX_VOLUME, Number(localStorage.getItem('onda.volume') ?? 80)));
  const [shuffle, setShuffle] = useState(() => localStorage.getItem('onda.shuffle') === '1');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [bpm, setBpm] = useState(110);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>(() => {
    const r = localStorage.getItem('onda.repeat');
    return r === 'all' || r === 'one' ? r : 'off';
  });
  useEffect(() => {
    localStorage.setItem('onda.shuffle', shuffle ? '1' : '0');
    localStorage.setItem('onda.repeat', repeat);
    window.dispatchEvent(new Event('onda:prefs'));
  }, [shuffle, repeat]);
  const [source, setSource] = useState(() => saved?.source ?? '');
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const goSeq = useRef(0);
  /** App de PC: le dice al reproductor cuánto amplificar por encima del 100 %. */
  const sendBoost = useCallback(
    (v: number) => {
      if (!canBoost) return;
      const f = document.getElementById(hostId) as HTMLIFrameElement | null;
      f?.contentWindow?.postMessage({ onda: 'boost', value: Math.max(1, v / 100) }, '*');
    },
    [hostId],
  );
  /**
   * Apps de PC y Android: con el vídeo tapado por la portada o la app en segundo plano, se pide a
   * YouTube la calidad mínima (lo aplica el script que Onda mete en el reproductor). El audio es el mismo.
   */
  // el temporizador para dormir pausa con esto
  useEffect(() => registerSleepPause(() => playerRef.current?.pauseVideo()), []);
  const sendQuality = useCallback(() => {
    const f = document.getElementById(hostId) as HTMLIFrameElement | null;
    // Si el vídeo no se ve, la calidad más baja (144p): el sonido no cambia con la calidad
    f?.contentWindow?.postMessage({ onda: 'quality', level: videoVisible() ? 'auto' : 'small' }, '*');
    // Apps: ecualizador (graves y agudos)
    const { eqBass = 0, eqTreble = 0 } = settingsStore.get();
    if (canEq) f?.contentWindow?.postMessage({ onda: 'eq', bass: eqBass, treble: eqTreble }, '*');
    // Apps de PC y Android: igualar el volumen entre canciones (lo hace el script de sonido del reproductor)
    f?.contentWindow?.postMessage({ onda: 'normalize', on: settingsStore.get().normalize !== false }, '*');
  }, [hostId]);
  useEffect(() => onVideoVisible(() => sendQuality()), [sendQuality]);
  useEffect(() => {
    const offVis = onVisibility(sendQuality);
    const offSet = onDataSaverChange(sendQuality);
    // al tocar «Igualar volumen» o el ecualizador en Ajustes, se aplica al momento
    let last = '';
    const offPrefs = settingsStore.subscribe(() => {
      const { normalize, eqBass, eqTreble } = settingsStore.get();
      const k = `${normalize}|${eqBass}|${eqTreble}`;
      if (k !== last) (last = k), sendQuality();
    });
    return () => {
      offVis();
      offSet();
      offPrefs();
    };
  }, [sendQuality]);
  const volRef = useRef(volume);
  volRef.current = volume;

  /** Busca por adelantado el vídeo de las siguientes canciones, para que empiecen al momento. */
  const prefetch = useCallback((q: Track[], i: number) => {
    for (const k of savingData() ? [i + 1] : [i + 1, i + 2]) {
      const t = q[k];
      if (!t || !needsVideo(t)) continue;
      const key = trackKey(t);
      resolveTrack(t)
        .then((r) => {
          // primero la clave (barata); solo a esa canción se le mira si le falta el vídeo
          const fix = (list: Track[]) => list.map((x) => (trackKey(x) === key && needsVideo(x) ? r : x));
          s.current.queue = fix(s.current.queue);
          setQueue(fix);
        })
        .catch(() => {});
    }
  }, []);

  const current = index >= 0 ? (queue[index] ?? null) : null;

  // Al abrir: la barra enseña el punto donde se dejó la canción
  useState(() => saved && position.set(saved.pos));

  // Llegan de tu cuenta (p. ej. al entrar en un aparato nuevo): aleatorio, repetir y, si no suena nada, la última canción
  useEffect(() => {
    const onRemote = () => {
      setShuffle(localStorage.getItem('onda.shuffle') === '1');
      const r = localStorage.getItem('onda.repeat');
      setRepeat(r === 'all' || r === 'one' ? r : 'off');
      if (s.current.index >= 0) return;
      const ses = readSession();
      if (!ses) return;
      setQueue(ses.queue);
      s.current.queue = ses.queue;
      setIndex(ses.index);
      setSource(ses.source);
      setDur(ses.queue[ses.index].durationMs);
      position.set(ses.pos);
      resumeAt.current = ses.pos;
    };
    window.addEventListener('onda:prefs-remote', onRemote);
    return () => window.removeEventListener('onda:prefs-remote', onRemote);
  }, []);

  // App de Android: al volver a abrir Onda después de quitarla de recientes, la página vieja (que
  // seguía sonando) pasa aquí la canción y el segundo exactos, se para, y la nueva sigue sonando.
  const playingNow = useRef(false);
  playingNow.current = isPlaying;
  useEffect(() => {
    (window as unknown as { __ondaHandoff?: () => number }).__ondaHandoff = () => {
      const p = playerRef.current;
      if (p && s.current.current) {
        try {
          position.set(p.getCurrentTime() * 1000);
        } catch {
          /* reproductor sin cargar */
        }
      }
      window.dispatchEvent(new Event('pagehide')); // guarda cola, canción y segundo
      localStorage.setItem('onda.resumeAfterUpdate', playingNow.current ? '1' : '0');
      p?.pauseVideo();
      return 1;
    };
  }, []);

  // Guardar lo que suena (cola, canción y segundo) para la próxima vez
  useEffect(() => {
    const save = () => {
      if (index < 0 || !queue[index]) return localStorage.removeItem(SESSION_KEY);
      // Solo un trozo de la cola alrededor de la canción, para no llenar el almacenamiento
      const from = Math.max(0, index - 50);
      const q = queue.slice(from, index + 150);
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify({ queue: q, index: index - from, pos: Math.round(position.get()), source }));
      } catch {
        /* lleno */
      }
    };
    save();
    let last = 0;
    const unsub = position.subscribe(() => {
      const now = Date.now();
      if (now - last > 5000) {
        last = now;
        save();
      }
    });
    window.addEventListener('pagehide', save);
    return () => {
      unsub();
      window.removeEventListener('pagehide', save);
    };
  }, [queue, index, source]);
  // la lista de la que se está escuchando, en su orden: para quitar el aleatorio y para volver a mezclarla al acabar
  const base = useRef<Track[] | null>(null);
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const s = useRef({ queue, index, current });
  s.current = { queue, index, current };

  // Seguimiento de la escucha actual (para el resumen anual)
  const listen = useRef<{ id: string; ts: number; ms: number; logged: boolean; last: number; flushed?: number } | null>(null);

  const flushListen = useCallback(() => {
    const l = listen.current;
    if (l?.logged) library.updatePlayMs(l.ts, l.id, Math.round(l.ms));
  }, []);

  const dropRepeatOne = (t: Track | undefined) => {
    const cur = s.current.current;
    if (repeatRef.current !== 'one' || !t || !cur || trackKey(t) === trackKey(cur)) return;
    repeatRef.current = 'all';
    setRepeat('all');
  };

  const go = useCallback(
    async (i: number, q = s.current.queue, startMs = 0) => {
      resumeAt.current = null;
      // canción larga que deja de sonar: se apunta por dónde iba
      {
        const p = playerRef.current;
        const cur = s.current.current;
        if (p && cur?.id) savePos(cur.id, p.getCurrentTime() * 1000, p.getDuration() * 1000);
      }
      flushListen();
      listen.current = null;
      const t = q[i];
      // «Repetir una» es para la canción que suena: al poner otra se quita (vuelve a «Repetir todo»)
      dropRepeatOne(t);
      if (!t) {
        setPlaying(false);
        return;
      }
      const my = ++goSeq.current;
      setIndex(i);
      position.set(startMs);
      setDur(t.durationMs);
      setError(null);
      let ready = t;
      if (needsVideo(t)) {
        setLoading(true);
        playerRef.current?.pauseVideo();
        try {
          ready = await resolveTrack(t);
        } catch (e) {
          if (my !== goSeq.current) return;
          setLoading(false);
          setError((e as Error).message);
          return;
        }
        if (my !== goSeq.current) return;
        setQueue((cur) => cur.map((x, k) => (k === i ? ready : x)));
        s.current.queue = s.current.queue.map((x, k) => (k === i ? ready : x));
      }
      setLoading(false);
      // podcasts y sesiones largas: se sigue por donde ibas
      if (!startMs) {
        startMs = longResume(ready.id);
        if (startMs) position.set(startMs);
      }
      playerRef.current?.loadVideoById(ready.id, startMs ? startMs / 1000 : undefined);
      window.setTimeout(() => my === goSeq.current && prefetch(s.current.queue, i), 2500);
      // Tempo de la canción para el visualizador
      setBpm(ready.bpm || 110);
      if (ready.dz && !ready.bpm)
        catalog.track(ready.dz).then((d) => my === goSeq.current && d.bpm && setBpm(d.bpm)).catch(() => {});
    },
    [flushListen, prefetch],
  );

  const next = useCallback(async () => {
    const { index, queue, current } = s.current;
    if (repeatRef.current === 'one' && current) {
      playerRef.current?.seekTo(0, true);
      playerRef.current?.playVideo();
      return;
    }
    if (index + 1 < queue.length) return go(index + 1);
    if (repeatRef.current === 'all' && queue.length) return go(0);
    // En aleatorio, al acabar se vuelve a mezclar la misma lista (no se pasa a canciones parecidas)
    if (shuffleRef.current && base.current && base.current.length > 1) {
      const ck = current ? trackKey(current) : '';
      const q = [...queue, ...shuffled(base.current.filter((t) => trackKey(t) !== ck))];
      setQueue(q);
      s.current.queue = q;
      return go(index + 1, q);
    }
    // Fin de la cola: reproducción automática con canciones parecidas
    if (current && settingsStore.get().autoplay) {
      try {
        const more = (await radioFor(current)).filter((t) => !queue.some((q) => q.title === t.title && q.artist === t.artist)).slice(0, 15);
        if (more.length) {
          const q = [...s.current.queue, ...more];
          setQueue(q);
          s.current.queue = q;
          return go(index + 1, q);
        }
      } catch {
        /* sin radio */
      }
    }
    playerRef.current?.pauseVideo();
    setPlaying(false);
  }, [go]);

  // Crear el reproductor de YouTube una vez
  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        playerRef.current = new YT.Player(hostId, {
          host: 'https://www.youtube-nocookie.com',
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, iv_load_policy: 3, fs: 0, origin: location.origin },
          events: {
            onReady: (e) => {
              e.target.setVolume(Math.min(100, volume));
              sendBoost(volume);
              sendQuality();
              setReady(true);
            },
            onStateChange: (e) => {
              if (e.data === YT_STATE.PLAYING) {
                setPlaying(true);
                sendQuality();
                sendBoost(volRef.current);
              }
              else if (e.data === YT_STATE.PAUSED) setPlaying(false);
              else if (e.data === YT_STATE.ENDED) {
                // temporizador «al acabar la canción»: se para aquí
                if (sleepAtTrackEnd()) {
                  setPlaying(false);
                  return;
                }
                void next();
              }
            },
            onError: (e) => {
              // Si el vídeo no se deja reproducir, probamos con otro de la misma búsqueda (sin gastar cupo)
              const cur = s.current.current;
              // Error 5 (fallo puntual del reproductor): se reintenta el mismo vídeo una vez antes de descartarlo
              if (cur && e.data === 5 && retried.current !== cur.id) {
                retried.current = cur.id;
                window.setTimeout(() => playerRef.current?.loadVideoById(cur.id), 800);
                return;
              }
              // Versión elegida a mano que no se deja poner: vuelve la de antes, por el mismo segundo
              const back = picked.current;
              if (cur && back && back.key === trackKey(cur) && back.to === cur.id && (e.data === 101 || e.data === 150)) {
                picked.current = null;
                markBlocked(cur.id);
                // se queda la elección de antes (si la había)
                if (back.prevPin) pinVideo(cur, back.prevPin);
                else unpin(cur, cur.id);
                const fixed = { ...cur, id: back.from };
                const i = s.current.index;
                s.current.queue = s.current.queue.map((x, k) => (k === i ? fixed : x));
                setQueue(s.current.queue);
                playerRef.current?.loadVideoById(back.from, back.at);
                setError('Esa versión no deja ponerse fuera de YouTube. Sigue la de antes; prueba otra.');
                window.setTimeout(() => setError(null), 5000);
                return;
              }
              if (cur && (e.data === 101 || e.data === 150 || e.data === 100 || e.data === 5)) {
                const alt = nextCandidate(cur, cur.id);
                if (alt) {
                  const fixed = { ...cur, id: alt };
                  const i = s.current.index;
                  setQueue((q) => q.map((x, k) => (k === i ? fixed : x)));
                  s.current.queue = s.current.queue.map((x, k) => (k === i ? fixed : x));
                  playerRef.current?.loadVideoById(alt);
                  return;
                }
              }
              const msg =
                e.data === 101 || e.data === 150
                  ? 'El autor no permite reproducir este vídeo fuera de YouTube. Saltando…'
                  : 'No se pudo reproducir este vídeo. Saltando…';
              setError(msg);
              window.setTimeout(() => void next(), 1500);
            },
          },
        });
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      cancelled = true;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [hostId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reloj: posición + tiempo escuchado. Cada 0,5 s con la app a la vista; en segundo plano (o con la
  // pantalla apagada) solo hay que contar el tiempo escuchado, así que cada 5 s: menos batería.
  const [hiddenNow, setHiddenNow] = useState(appHidden);
  useEffect(() => onVisibility(() => setHiddenNow(appHidden())), []);
  useEffect(() => {
    if (!isPlaying) {
      if (listen.current) listen.current.last = 0;
      return;
    }
    let lastSave = Date.now();
    const id = window.setInterval(() => {
      const p = playerRef.current;
      const cur = s.current.current;
      if (!p || !cur) return;
      if (!appHidden()) {
        position.set(p.getCurrentTime() * 1000);
        const d = p.getDuration() * 1000;
        if (d) setDur((x) => (Math.abs(x - d) > 500 ? d : x));
      }
      if (Date.now() - lastSave > 10_000) {
        lastSave = Date.now();
        savePos(cur.id, p.getCurrentTime() * 1000, p.getDuration() * 1000);
      }

      const now = Date.now();
      let l = listen.current;
      if (!l || l.id !== cur.id) l = listen.current = { id: cur.id, ts: now, ms: 0, logged: false, last: now };
      if (l.last) l.ms += Math.min(now - l.last, 16_000);
      l.last = now;
      if (!l.logged && l.ms >= COUNT_AFTER_MS) {
        l.logged = true;
        l.flushed = l.ms;
        library.addPlay({ id: cur.id, title: cur.title, artist: cur.artist, thumb: cur.thumb, cover: cur.cover, artistId: cur.artistId, ts: l.ts, ms: Math.round(l.ms) });
      } else if (l.logged && l.ms - (l.flushed ?? 0) >= 60_000) {
        l.flushed = l.ms;
        flushListen();
      }
      // con la pantalla apagada basta cada 15 s: el móvil se despierta 3 veces menos
    }, hiddenNow ? 15_000 : isMobile ? 1000 : 500);
    return () => window.clearInterval(id);
  }, [isPlaying, flushListen, hiddenNow]);

  useEffect(() => {
    const onHide = () => flushListen();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flushListen]);

  const controls = {
    playList: (tracks: Track[], start = 0, from = '') => {
      setSource(from);
      base.current = tracks.length > 1 ? tracks.slice() : null;
      let q = tracks.slice();
      let i = start;
      if (shuffle) {
        const first = q[start];
        q = [first, ...shuffled(q.filter((_, k) => k !== start))];
        i = 0;
      }
      setQueue(q);
      void go(i, q);
    },
    addToQueue: (t: Track) => {
      if (s.current.index < 0) return controls.playList([t]);
      setQueue((q) => [...q.slice(0, s.current.index + 1), t, ...q.slice(s.current.index + 1)]);
    },
    appendToQueue: (t: Track) => {
      if (s.current.index < 0) return controls.playList([t]);
      setQueue((q) => [...q, t]);
    },
    removeFromQueue: (i: number) => {
      if (i === s.current.index) return;
      setQueue((q) => q.filter((_, k) => k !== i));
      if (i < s.current.index) setIndex((x) => x - 1);
    },
    /** Mueve una canción de la cola (de «A continuación») a otro sitio */
    moveInQueue: (from: number, to: number) => {
      const cur = s.current.index;
      if (from === to || from <= cur || to <= cur) return;
      setQueue((q) => {
        if (from >= q.length || to >= q.length) return q;
        const copy = q.slice();
        const [t] = copy.splice(from, 1);
        copy.splice(to, 0, t);
        s.current.queue = copy;
        return copy;
      });
    },
    startRadio: async (t: Track) => {
      const more = await radioFor(t).catch(() => []);
      controls.playList([t, ...more]);
    },
    play: () => (resumeAt.current != null ? void go(s.current.index, s.current.queue, resumeAt.current) : playerRef.current?.playVideo()),
    pause: () => playerRef.current?.pauseVideo(),
    togglePlay: () => {
      if (!s.current.current || loading) return;
      // Canción recuperada de la última vez: se carga ahora, desde donde se dejó
      if (resumeAt.current != null) return void go(s.current.index, s.current.queue, resumeAt.current);
      if (isPlaying) playerRef.current?.pauseVideo();
      else playerRef.current?.playVideo();
    },
    // a mano: con «Repetir una» se quita el bucle y pasa a la siguiente (al acabar sola, se repite)
    next: () => {
      if (repeatRef.current === 'one') {
        repeatRef.current = 'all';
        setRepeat('all');
      }
      return next();
    },
    previous: () => {
      const p = playerRef.current;
      if (p && p.getCurrentTime() > 3) p.seekTo(0, true);
      else if (s.current.index > 0) void go(s.current.index - 1);
      else p?.seekTo(0, true);
    },
    seek: (ms: number) => {
      position.set(ms);
      if (resumeAt.current != null) return void (resumeAt.current = ms);
      playerRef.current?.seekTo(ms / 1000, true);
    },
    setVolume: (raw: number) => {
      const v = Math.round(Math.max(0, Math.min(MAX_VOLUME, raw)));
      setVol(v);
      localStorage.setItem('onda.volume', String(v));
      playerRef.current?.setVolume(Math.min(100, v));
      sendBoost(v);
    },
    // Con algo sonando: al activarlo se mezcla lo que queda; al quitarlo, se vuelve al orden de la lista
    // desde la canción que suena (sin cortarla)
    toggleShuffle: () => {
      const on = !shuffleRef.current;
      setShuffle(on);
      const { queue: q, index: i, current: cur } = s.current;
      if (i < 0 || !cur) return;
      if (on) {
        const nq = [...q.slice(0, i + 1), ...shuffled(q.slice(i + 1))];
        setQueue(nq);
        s.current.queue = nq;
      } else if (base.current) {
        const k = base.current.findIndex((t) => trackKey(t) === trackKey(cur));
        if (k >= 0) {
          setQueue(base.current.slice());
          setIndex(k);
          s.current = { ...s.current, queue: base.current.slice(), index: k };
        }
      }
    },
    cycleRepeat: () => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
    skip: (ms: number) => {
      const p = playerRef.current;
      if (!p) return;
      const t = Math.max(0, p.getCurrentTime() * 1000 + ms);
      position.set(t);
      p.seekTo(t / 1000, true);
    },
    jumpTo: (i: number) => void go(i),
    /** "Cambiar versión": pone otro vídeo para la canción que suena (por el mismo segundo) y lo recuerda. */
    pickVersion: (id: string) => {
      const i = s.current.index;
      const cur = s.current.queue[i];
      if (!cur || cur.id === id) return;
      const prevPin = pinnedVideo(cur);
      pinVideo(cur, id);
      let at0 = 0;
      try {
        at0 = playerRef.current?.getCurrentTime() ?? 0;
      } catch {
        /* sin cargar */
      }
      picked.current = { key: trackKey(cur), from: cur.id, to: id, at: at0, prevPin };
      const fixed = { ...cur, id, thumb: cur.thumb || `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
      s.current.queue = s.current.queue.map((x, k) => (k === i ? fixed : x));
      setQueue(s.current.queue);
      let at = 0;
      try {
        at = playerRef.current?.getCurrentTime() ?? 0;
      } catch {
        /* sin cargar */
      }
      playerRef.current?.loadVideoById(id, at);
    },
    /** Segundo exacto de la canción (aunque la app esté minimizada y la barra no se mueva). */
    timeMs: () => {
      try {
        const t = playerRef.current?.getCurrentTime();
        if (t != null && s.current.current && resumeAt.current == null) return t * 1000;
      } catch {
        /* reproductor sin cargar */
      }
      return position.get();
    },
    /** Pone esta cola tal cual (sin barajar), en esa canción y ese segundo. Para pasar la música entre aparatos. */
    restore: (q: Track[], i: number, posMs: number, from: string, play: boolean) => {
      if (!q[i]) return;
      setSource(from);
      setQueue(q);
      s.current.queue = q;
      if (play) return void go(i, q, posMs);
      playerRef.current?.pauseVideo();
      setIndex(i);
      setDur(q[i].durationMs);
      position.set(posMs);
      resumeAt.current = posMs;
    },
  };

  const state: PlayerState = { queue, index, current, isPlaying, durationMs, volume, shuffle, ready, loading, error, bpm, repeat, source };
  return { state, controls };
}

export type Player = ReturnType<typeof usePlayer>;
