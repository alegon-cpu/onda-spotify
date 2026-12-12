import { useCallback, useEffect, useRef, useState } from 'react';
import { library } from '../lib/store';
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
  error: string | null;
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
    (i: number, q = s.current.queue) => {
      flushListen();
      listen.current = null;
      const t = q[i];
      if (!t) {
        setPlaying(false);
        return;
      }
      setIndex(i);
      setPos(0);
      setDur(t.durationMs);
      setError(null);
      playerRef.current?.loadVideoById(t.id);
    },
    [flushListen],
  );

  const next = useCallback(() => {
    const { index, queue } = s.current;
    if (index + 1 < queue.length) go(index + 1);
    else {
      playerRef.current?.pauseVideo();
      setPlaying(false);
    }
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
              else if (e.data === YT_STATE.ENDED) next();
            },
            onError: (e) => {
              const msg =
                e.data === 101 || e.data === 150
                  ? 'El autor no permite reproducir este vídeo fuera de YouTube. Saltando…'
                  : 'No se pudo reproducir este vídeo. Saltando…';
              setError(msg);
              window.setTimeout(next, 1500);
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
        library.addPlay({ id: cur.id, title: cur.title, artist: cur.artist, thumb: cur.thumb, ts: l.ts, ms: Math.round(l.ms) });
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
    playList: (tracks: Track[], start = 0) => {
      let q = tracks.slice();
      let i = start;
      if (shuffle) {
        const first = q[start];
        q = [first, ...shuffled(q.filter((_, k) => k !== start))];
        i = 0;
      }
      setQueue(q);
      go(i, q);
    },
    addToQueue: (t: Track) => {
      if (s.current.index < 0) return controls.playList([t]);
      setQueue((q) => [...q.slice(0, s.current.index + 1), t, ...q.slice(s.current.index + 1)]);
    },
    play: () => playerRef.current?.playVideo(),
    pause: () => playerRef.current?.pauseVideo(),
    togglePlay: () => {
      if (!s.current.current) return;
      if (isPlaying) playerRef.current?.pauseVideo();
      else playerRef.current?.playVideo();
    },
    next,
    previous: () => {
      const p = playerRef.current;
      if (p && p.getCurrentTime() > 3) p.seekTo(0, true);
      else if (s.current.index > 0) go(s.current.index - 1);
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
    jumpTo: (i: number) => go(i),
  };

  const state: PlayerState = { queue, index, current, isPlaying, positionMs, durationMs, volume, shuffle, ready, error };
  return { state, controls };
}

export type Player = ReturnType<typeof usePlayer>;
