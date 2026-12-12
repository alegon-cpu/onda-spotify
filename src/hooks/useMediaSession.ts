import { useEffect, useRef } from 'react';
import type { PlaybackState } from '../lib/api';
import type { Playback } from './usePlayback';

/**
 * Audio silencioso en bucle. El navegador solo muestra la canción en la pantalla de
 * bloqueo / teclas multimedia si ESTA página está reproduciendo audio; el audio real del
 * SDK vive en un iframe de Spotify, y en modo mando suena en otro dispositivo.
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

export function useMediaSession(state: PlaybackState | null, controls: Playback['controls'], keepAlive: boolean) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ms = 'mediaSession' in navigator ? navigator.mediaSession : null;
  const ctrl = useRef(controls);
  ctrl.current = controls;

  // Handlers (una vez)
  useEffect(() => {
    if (!ms) return;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* acción no soportada en este navegador */
      }
    };
    set('play', () => void ctrl.current.play());
    set('pause', () => void ctrl.current.pause());
    set('previoustrack', () => void ctrl.current.previous());
    set('nexttrack', () => void ctrl.current.next());
    set('seekto', (d) => d.seekTime != null && void ctrl.current.seek(d.seekTime * 1000));
    set('stop', () => void ctrl.current.pause());
    return () => {
      (['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'stop'] as MediaSessionAction[]).forEach((a) => set(a, null));
    };
  }, [ms]);

  // Metadatos de la canción
  const item = state?.item;
  useEffect(() => {
    if (!ms) return;
    if (!item) {
      ms.metadata = null;
      return;
    }
    ms.metadata = new MediaMetadata({
      title: item.name,
      artist: item.artists.map((a) => a.name).join(', '),
      album: item.album.name,
      artwork: item.album.images.map((i) => ({
        src: i.url,
        sizes: i.width ? `${i.width}x${i.height}` : '640x640',
        type: 'image/jpeg',
      })),
    });
  }, [ms, item?.uri]); // eslint-disable-line react-hooks/exhaustive-deps

  // Estado y posición
  const playing = !!state?.is_playing;
  useEffect(() => {
    if (!ms) return;
    ms.playbackState = item ? (playing ? 'playing' : 'paused') : 'none';
    if (item && state?.progress_ms != null && ms.setPositionState) {
      try {
        ms.setPositionState({
          duration: item.duration_ms / 1000,
          position: Math.min(state.progress_ms, item.duration_ms) / 1000,
          playbackRate: 1,
        });
      } catch {
        /* valores fuera de rango */
      }
    }
  }, [ms, item, playing, state?.progress_ms]);

  // Audio "ancla" para que el sistema muestre los controles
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
