import { useCallback, useEffect, useRef, useState } from 'react';
import { library, settingsStore } from '../lib/store';
import { nextCandidate, resolveTrack } from '../lib/youtube';
import { radioFor } from '../lib/recs';
import { catalog } from '../lib/deezer';
import type { Track } from '../lib/types';
import { loadYouTubeApi, YT_STATE, type YTPlayer } from '../lib/ytPlayer';

const COUNT_AFTER_MS = 30_000; // una escucha cuenta a partir de 30 s

export interface PlayerState {
  queue: Track[];
  index: number;
  current: Track | null;
  isPlaying: boolean;
  positionMs: number;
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
  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(-1);
  const [isPlaying, setPlaying] = useState(false);
  const [positionMs, setPos] = useState(0);
  const [durationMs, setDur] = useState(0);
  const [volume, setVol] = useState(() => Number(localStorage.getItem('onda.volume') ?? 80));
  const [shuffle, setShuffle] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [bpm, setBpm] = useState(110);
  const [repeat, setRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [source, setSource] = useState('');
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const goSeq = useRef(0);

  const current = index >= 0 ? (queue[index] ?? null) : null;
  const s = useRef({ queue, index, current });
  s.current = { queue, index, current };

  // Seguimiento de la escucha actual (para el resumen anual)
  const listen = useRef<{ id: string; ts: number; ms: number; logged: boolean; last: number } | null>(null);

  const flushListen = useCallback(() => {
    const l = listen.current;
    if (l?.logged) library.updatePlayMs(l.ts, l.id, Math.round(l.ms));
  }, []);

  const go = useCallback(
    async (i: number, q = s.current.queue) => {
      flushListen();
      listen.current = null;
      const t = q[i];
      if (!t) {
        setPlaying(false);
        return;
      }
      const my = ++goSeq.current;
      setIndex(i);
      setPos(0);
      setDur(t.durationMs);
      setError(null);
      let ready = t;
      if (!t.id) {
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
      playerRef.current?.loadVideoById(ready.id);
      // Tempo de la canción para el visualizador
      setBpm(ready.bpm || 110);
      if (ready.dz && !ready.bpm)
        catalog.track(ready.dz).then((d) => my === goSeq.current && d.bpm && setBpm(d.bpm)).catch(() => {});
    },
    [flushListen],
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
              e.target.setVolume(volume);
              setReady(true);
            },
            onStateChange: (e) => {
              if (e.data === YT_STATE.PLAYING) setPlaying(true);
              else if (e.data === YT_STATE.PAUSED) setPlaying(false);
              else if (e.data === YT_STATE.ENDED) void next();
            },
            onError: (e) => {
              // Si es una canción del catálogo, probamos con otro vídeo de la misma búsqueda
              const cur = s.current.current;
              if (cur && (cur.dz || cur.album) && (e.data === 101 || e.data === 150 || e.data === 100)) {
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

  // Reloj: posición + tiempo escuchado
  useEffect(() => {
    if (!isPlaying) {
      if (listen.current) listen.current.last = 0;
      return;
    }
    const id = window.setInterval(() => {
      const p = playerRef.current;
      const cur = s.current.current;
      if (!p || !cur) return;
      setPos(p.getCurrentTime() * 1000);
      const d = p.getDuration() * 1000;
      if (d) setDur(d);

      const now = Date.now();
      let l = listen.current;
      if (!l || l.id !== cur.id) l = listen.current = { id: cur.id, ts: now, ms: 0, logged: false, last: now };
      if (l.last) l.ms += Math.min(now - l.last, 2000);
      l.last = now;
      if (!l.logged && l.ms >= COUNT_AFTER_MS) {
        l.logged = true;
        library.addPlay({ id: cur.id, title: cur.title, artist: cur.artist, thumb: cur.thumb, cover: cur.cover, artistId: cur.artistId, ts: l.ts, ms: Math.round(l.ms) });
      } else if (l.logged && Math.round(l.ms / 1000) % 15 === 0) {
        flushListen();
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [isPlaying, flushListen]);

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
    startRadio: async (t: Track) => {
      const more = await radioFor(t).catch(() => []);
      controls.playList([t, ...more]);
    },
    play: () => playerRef.current?.playVideo(),
    pause: () => playerRef.current?.pauseVideo(),
    togglePlay: () => {
      if (!s.current.current || loading) return;
      if (isPlaying) playerRef.current?.pauseVideo();
      else playerRef.current?.playVideo();
    },
    next,
    previous: () => {
      const p = playerRef.current;
      if (p && p.getCurrentTime() > 3) p.seekTo(0, true);
      else if (s.current.index > 0) void go(s.current.index - 1);
      else p?.seekTo(0, true);
    },
    seek: (ms: number) => {
      setPos(ms);
      playerRef.current?.seekTo(ms / 1000, true);
    },
    setVolume: (v: number) => {
      setVol(v);
      localStorage.setItem('onda.volume', String(v));
      playerRef.current?.setVolume(v);
    },
    toggleShuffle: () => setShuffle((x) => !x),
    cycleRepeat: () => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
    skip: (ms: number) => {
      const p = playerRef.current;
      if (!p) return;
      const t = Math.max(0, p.getCurrentTime() * 1000 + ms);
      setPos(t);
      p.seekTo(t / 1000, true);
    },
    jumpTo: (i: number) => void go(i),
  };

  const state: PlayerState = { queue, index, current, isPlaying, positionMs, durationMs, volume, shuffle, ready, loading, error, bpm, repeat, source };
  return { state, controls };
}

export type Player = ReturnType<typeof usePlayer>;
