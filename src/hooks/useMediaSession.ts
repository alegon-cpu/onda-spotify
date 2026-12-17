import { useEffect, useRef } from 'react';
import { position, type Player } from './usePlayer';
import { nativeMedia, nativeStop, nativeUpdate, onNativeAction } from '../lib/nativeMedia';
import { settingsStore, useStore } from '../lib/store';

/**
 * Audio silencioso en bucle. El navegador solo muestra la canción en la pantalla de
 * bloqueo / teclas multimedia si ESTA página está reproduciendo audio; el audio real del
 * reproductor vive en un iframe de YouTube.
 */
function makeSilentWav(seconds = 5, rate = 8000) {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const w = (o: number, str: string) => [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  new Uint8Array(buf, 44).fill(128); // 8 bits sin signo: 128 = silencio
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

export function useMediaSession(player: Player, keepAlive: boolean) {
  useNativeMedia(player);
  if (nativeMedia) keepAlive = false; // la app de Android ya mantiene viva la música
  const { state, controls } = player;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
  const ctrl = useRef(controls);
  ctrl.current = controls;

  useEffect(() => {
    if (!ms) return;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* acción no soportada */
      }
    };
    set('play', () => ctrl.current.play());
    set('pause', () => ctrl.current.pause());
    set('previoustrack', () => ctrl.current.previous());
    set('nexttrack', () => ctrl.current.next());
    set('seekto', (d) => d.seekTime != null && ctrl.current.seek(d.seekTime * 1000));
    set('stop', () => ctrl.current.pause());
    return () => {
      (['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'stop'] as MediaSessionAction[]).forEach((a) => set(a, null));
    };
  }, [ms]);

  const t = state.current;
  useEffect(() => {
    if (!ms) return;
    ms.metadata = t
      ? new MediaMetadata({
          title: t.title,
          artist: t.artist,
          album: t.album ?? 'Onda',
          artwork: t.cover
            ? [{ src: t.cover, sizes: '500x500', type: 'image/jpeg' }]
            : [
                { src: `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg`, sizes: '320x180', type: 'image/jpeg' },
                { src: `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' },
              ],
        })
      : null;
  }, [ms, t]);

  const playing = state.isPlaying;
  useEffect(() => {
    if (!ms) return;
    ms.playbackState = t ? (playing ? 'playing' : 'paused') : 'none';
  }, [ms, t, playing]);

  // Posición para la pantalla de bloqueo: cada ~5 s, sin redibujar la app.
  useEffect(() => {
    if (!ms?.setPositionState || !t || !state.durationMs) return;
    let last = -1;
    const push = () => {
      const p = position.get();
      const step = Math.floor(p / 5000);
      if (step === last) return;
      last = step;
      try {
        ms.setPositionState!({ duration: state.durationMs / 1000, position: Math.min(p, state.durationMs) / 1000, playbackRate: 1 });
      } catch {
        /* fuera de rango */
      }
    };
    push();
    return position.subscribe(push);
  }, [ms, t, state.durationMs]);

  useEffect(() => {
    if (!keepAlive) return;
    if (!audioRef.current) {
      const a = new Audio(makeSilentWav());
      a.loop = true;
      a.setAttribute('playsinline', '');
      audioRef.current = a;
    }
    const a = audioRef.current;
    if (playing) void a.play().catch(() => {});
    else a.pause();
  }, [playing, keepAlive]);

  useEffect(() => () => audioRef.current?.pause(), []);
}

/** App de Android: canción, estado y posición a la notificación; sus botones, al reproductor. */
function useNativeMedia(player: Player) {
  const { state, controls } = player;
  const ctrl = useRef(controls);
  ctrl.current = controls;

  useEffect(() => {
    onNativeAction((action, ms) => {
      const c = ctrl.current;
      if (action === 'play') c.play();
      else if (action === 'pause') c.pause();
      else if (action === 'next') c.next();
      else if (action === 'previous') c.previous();
      else if (action === 'seekto' && ms != null) c.seek(ms);
    });
  }, []);

  const t = state.current;
  const playing = state.isPlaying || state.loading;
  const dur = state.durationMs;
  // lo que viene después (para el widget grande de Android)
  const next = state.queue
    .slice(state.index + 1, state.index + 4)
    .map((x) => `${x.title} · ${x.artist}`)
    .join('\n');
  const resumeOnPlug = !!useStore(settingsStore).resumeOnPlug;
  useEffect(() => {
    if (!nativeMedia) return;
    if (!t) return nativeStop();
    const send = () =>
      nativeUpdate({
        title: t.title,
        artist: t.artist,
        album: t.album ?? 'Onda',
        artwork: t.cover || `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`,
        playing,
        durationMs: dur || t.durationMs || 0,
        positionMs: Math.round(position.get()),
        next,
        resumeOnPlug,
      });
    send();
    // la barra de la notificación avanza sola; se corrige si se salta a otro punto
    let last = position.get();
    let lastAt = Date.now();
    return position.subscribe(() => {
      const p = position.get();
      const expected = last + (playing ? Date.now() - lastAt : 0);
      if (Math.abs(p - expected) > 3000) send();
      last = p;
      lastAt = Date.now();
    });
  }, [t, playing, dur, next, resumeOnPlug]);
}
