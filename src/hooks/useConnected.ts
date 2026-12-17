import { appHidden } from '../lib/visibility';
import { useEffect, useMemo, useRef } from 'react';
import { position, type Player } from './usePlayer';
import { connect, reportLocal, send, setLocalSide, setTarget, useConnect, type Command, type RemoteDevice } from '../lib/remote';
import type { Track } from '../lib/types';

const MAX_QUEUE = 200;

/** Un trozo de la cola alrededor de la canción (las colas enormes no caben en una orden). */
function around(queue: Track[], index: number) {
  const from = Math.max(0, index - 50);
  const q = queue.slice(from, from + MAX_QUEUE);
  return { queue: q, index: index - from };
}

/** Lo que sabe el otro aparato de un track (solo lo necesario para mostrarlo y volver a buscarlo). */
const slim = (t: Track): RemoteDevice['track'] => ({
  id: t.id,
  title: t.title,
  artist: t.artist,
  cover: t.cover ?? '',
  thumb: t.thumb ?? '',
  durationMs: t.durationMs,
  ...(t.dz ? { dz: t.dz } : {}),
  ...(t.album ? { album: t.album } : {}),
  ...(t.artistId ? { artistId: t.artistId } : {}),
  ...(t.albumId ? { albumId: t.albumId } : {}),
});

/**
 * Onda Connect en el reproductor:
 *  - cuenta a los demás aparatos de la cuenta qué suena aquí y obedece sus órdenes;
 *  - si desde aquí se controla otro aparato, la barra, Reproduciendo y las listas muestran y
 *    mandan sobre lo que suena allí.
 */
let localPlayer: Player | null = null;

export function useConnected(raw: Player): Player & { remote: RemoteDevice | null } {
  const { devices, target } = useConnect();
  const rawRef = useRef(raw);
  rawRef.current = raw;
  localPlayer = raw;

  // Órdenes que llegan de otros aparatos
  useEffect(() => {
    setLocalSide({
      run(c: Command, from: string) {
        const { state, controls } = rawRef.current;
        switch (c.cmd) {
          case 'play':
            return controls.play();
          case 'pause':
            return controls.pause();
          case 'toggle':
            return controls.togglePlay();
          case 'next':
            return controls.next();
          case 'previous':
            return controls.previous();
          case 'shuffle':
            return controls.toggleShuffle();
          case 'repeat':
            return controls.cycleRepeat();
          case 'seek':
            return controls.seek(c.arg);
          case 'volume':
            return controls.setVolume(c.arg);
          case 'take': {
            // Otro aparato me pasa su música: si yo estaba controlando otro, dejo de hacerlo
            setTarget(null);
            const { queue, index, pos, source, play } = c.arg;
            return controls.restore(queue, index, pos, source, play);
          }
          case 'handoff': {
            // Me piden la música: se la paso a quien la pide y me paro
            if (!state.current) return;
            const { queue, index } = around(state.queue, state.index);
            void send(c.arg || from, { cmd: 'take', arg: { queue, index, pos: controls.timeMs(), source: state.source, play: state.isPlaying || state.loading } });
            return controls.pause();
          }
        }
      },
    });
    return () => setLocalSide(null);
  }, []);

  // Contar qué suena aquí
  const st = raw.state;
  useEffect(() => {
    const push = (force = false) =>
      reportLocal(
        {
          track: st.current ? slim(st.current) : null,
          playing: st.isPlaying || st.loading,
          pos: Math.round(rawRef.current.controls.timeMs()),
          at: Date.now(),
          volume: st.volume,
          shuffle: st.shuffle,
          repeat: st.repeat,
        },
        force,
      );
    push();
    // saltos a otro punto de la canción
    let last = position.get();
    let lastAt = Date.now();
    const unsub = position.subscribe(() => {
      const p = position.get();
      const expected = last + (st.isPlaying ? Date.now() - lastAt : 0);
      if (Math.abs(p - expected) > 3000) push(true);
      last = p;
      lastAt = Date.now();
    });
    return unsub;
  }, [st.current, st.isPlaying, st.loading, st.volume, st.shuffle, st.repeat]);

  const remote = target ? (devices.find((d) => d.id === target) ?? null) : null;

  // Mientras se controla otro aparato, la barra sigue su canción
  useEffect(() => {
    if (!remote) return;
    const tick = () => {
      const p = remote.pos + (remote.playing ? Date.now() - remote.at : 0);
      position.set(Math.max(0, Math.min(p, remote.track?.durationMs || p)));
    };
    tick();
    const iv = window.setInterval(() => !appHidden() && tick(), 1000);
    return () => {
      window.clearInterval(iv);
      position.set(rawRef.current.controls.timeMs());
    };
  }, [remote]);

  return useMemo(() => {
    if (!remote) return { ...raw, remote: null };
    const to = remote.id;
    const go = (c: Command) => void send(to, c);
    const t = remote.track as Track | null;
    const state = {
      ...raw.state,
      queue: t ? [t] : [],
      index: t ? 0 : -1,
      current: t,
      isPlaying: remote.playing,
      durationMs: t?.durationMs ?? 0,
      volume: remote.volume,
      shuffle: remote.shuffle,
      repeat: remote.repeat,
      ready: true,
      loading: false,
      error: null,
      source: `En ${remote.name}`,
    };
    const controls: Player['controls'] = {
      ...raw.controls,
      playList: (tracks: Track[], start = 0, from = '') => {
        const { queue, index } = around(tracks, start);
        go({ cmd: 'take', arg: { queue, index, pos: 0, source: from, play: true } });
      },
      play: () => go({ cmd: 'play' }),
      pause: () => go({ cmd: 'pause' }),
      togglePlay: () => go({ cmd: 'toggle' }),
      next: async () => go({ cmd: 'next' }),
      previous: () => go({ cmd: 'previous' }),
      seek: (ms: number) => {
        position.set(ms);
        go({ cmd: 'seek', arg: Math.round(ms) });
      },
      skip: (ms: number) => go({ cmd: 'seek', arg: Math.max(0, Math.round(position.get() + ms)) }),
      setVolume: (v: number) => go({ cmd: 'volume', arg: v }),
      toggleShuffle: () => go({ cmd: 'shuffle' }),
      cycleRepeat: () => go({ cmd: 'repeat' }),
      jumpTo: () => {},
      moveInQueue: () => {},
    };
    return { state, controls, remote };
  }, [raw, remote]);
}

/** Traer aquí lo que suena en otro aparato (que se pare allí). */
export function bringHere(id: string) {
  void send(id, { cmd: 'handoff' });
  setTarget(null);
}

/** Elegir dónde suena la música: otro aparato (se le pasa lo que suena aquí) o este (se trae). */
export function chooseDevice(id: string | null) {
  const raw = localPlayer;
  const cur = connect.get().target;
  if (!raw) return;
  if (id === cur) return;
  if (id === null) {
    if (cur) void send(cur, { cmd: 'handoff' });
    setTarget(null);
    return;
  }
  const { state, controls } = raw;
  if (cur) {
    // de un aparato remoto a otro: que el primero le pase la música al segundo
    void send(cur, { cmd: 'handoff', arg: id });
  } else if (state.current && (state.isPlaying || state.loading)) {
    // aquí estaba sonando: la música pasa a sonar allí (si no, solo se controla lo que suena allí)
    const { queue, index } = around(state.queue, state.index);
    void send(id, { cmd: 'take', arg: { queue, index, pos: controls.timeMs(), source: state.source, play: state.isPlaying || state.loading } });
    controls.pause();
  }
  setTarget(id);
}
