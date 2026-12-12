import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type PlaybackState, type Track } from '../lib/api';
import { getAccessToken } from '../lib/auth';
import { isIOS } from '../lib/device';
import { loadSdk, type SdkPlayer, type SdkState } from '../lib/sdk';

export type Mode = 'browser' | 'remote';
export type SdkStatus = 'off' | 'loading' | 'ready' | 'error';

const PLAYER_NAME = 'Onda (este dispositivo)';

function fromSdk(s: SdkState, deviceId: string, prev: PlaybackState | null): PlaybackState {
  const t = s.track_window.current_track;
  const item: Track | null = t
    ? {
        id: t.id ?? t.uri,
        uri: t.uri,
        name: t.name,
        duration_ms: t.duration_ms,
        artists: t.artists.map((a) => ({ id: a.uri, name: a.name })),
        album: { id: t.album.uri, name: t.album.name, images: t.album.images },
      }
    : null;
  return {
    is_playing: !s.paused,
    progress_ms: s.position,
    timestamp: Date.now(),
    shuffle_state: s.shuffle,
    repeat_state: (['off', 'context', 'track'] as const)[s.repeat_mode] ?? 'off',
    device: {
      id: deviceId,
      name: PLAYER_NAME,
      type: 'Computer',
      is_active: true,
      volume_percent: prev?.device.id === deviceId ? prev.device.volume_percent : 80,
    },
    item,
  };
}

export function usePlayback(mode: Mode, enabled: boolean) {
  const [state, setState] = useState<PlaybackState | null>(null);
  const [sdkStatus, setSdkStatus] = useState<SdkStatus>('off');
  const [sdkError, setSdkError] = useState<string | null>(null);
  const [stalled, setStalled] = useState(false);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const playerRef = useRef<SdkPlayer | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const deviceIdRef = useRef(deviceId);
  deviceIdRef.current = deviceId;

  // ---- Web Playback SDK (solo en modo navegador) ----
  useEffect(() => {
    if (!enabled || mode !== 'browser') {
      setSdkStatus('off');
      return;
    }
    let cancelled = false;
    let player: SdkPlayer | null = null;
    setSdkStatus('loading');
    setSdkError(null);
    setStalled(false);

    const fail = (msg: string) => {
      if (cancelled) return;
      setSdkStatus('error');
      setSdkError(msg);
    };
    // Si en 15 s no conecta, lo damos por fallido (habitual en iOS).
    const timeout = window.setTimeout(() => fail('El reproductor del navegador no ha conectado.'), 15000);

    loadSdk()
      .then((Spotify) => {
        if (cancelled) return;
        player = new Spotify.Player({
          name: PLAYER_NAME,
          volume: 0.8,
          getOAuthToken: (cb) => void getAccessToken().then((t) => t && cb(t)),
        });
        playerRef.current = player;
        player.addListener('ready', (({ device_id }: { device_id: string }) => {
          window.clearTimeout(timeout);
          if (cancelled) return;
          setDeviceId(device_id);
          setSdkStatus('ready');
        }) as never);
        player.addListener('not_ready', (() => setSdkStatus('loading')) as never);
        player.addListener('initialization_error', (({ message }: { message: string }) =>
          fail(`Este navegador no puede reproducir: ${message}`)) as never);
        player.addListener('authentication_error', (() => fail('Error de autenticación, vuelve a entrar.')) as never);
        player.addListener('account_error', (() =>
          fail('Hace falta una cuenta Spotify Premium para reproducir en el navegador.')) as never);
        player.addListener('playback_error', (({ message }: { message: string }) => setError(message)) as never);
        player.addListener('autoplay_failed', (() => setStalled(true)) as never);
        player.addListener('player_state_changed', ((s: SdkState | null) => {
          if (!s || cancelled) return;
          setState((prev) => fromSdk(s, deviceIdRef.current ?? '', prev));
        }) as never);
        return player.connect().then((ok) => {
          if (!ok) fail('El reproductor del navegador no ha podido conectarse.');
        });
      })
      .catch((e: Error) => fail(e.message));

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      player?.disconnect();
      playerRef.current = null;
      setDeviceId(null);
    };
  }, [mode, enabled]);

  // ---- Estado desde la Web API (sirve para ambos modos) ----
  const refresh = useCallback(async () => {
    try {
      const s = await api.state();
      // En modo navegador, si sonamos aquí, preferimos el estado del SDK.
      if (s?.device?.id && s.device.id === deviceIdRef.current && playerRef.current) {
        const local = await playerRef.current.getCurrentState();
        if (local) {
          setState((prev) => ({ ...fromSdk(local, s.device.id!, prev), device: s.device }));
          return;
        }
      }
      setState(s ?? null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    let id = 0;
    const schedule = () => {
      window.clearInterval(id);
      id = window.setInterval(refresh, document.hidden ? 10000 : 3000);
    };
    schedule();
    const onVis = () => {
      schedule();
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, refresh]);

  // ---- Detección de cortes en iOS: dice que suena pero la posición no avanza ----
  useEffect(() => {
    if (!isIOS || mode !== 'browser' || sdkStatus !== 'ready') return;
    let last = -1;
    let frozen = 0;
    const id = window.setInterval(async () => {
      const s = await playerRef.current?.getCurrentState();
      if (!s || s.paused) {
        frozen = 0;
        return;
      }
      frozen = s.position === last ? frozen + 1 : 0;
      last = s.position;
      if (frozen >= 3) setStalled(true);
    }, 3000);
    return () => window.clearInterval(id);
  }, [mode, sdkStatus]);

  // ---- Controles ----
  const isLocal = () => mode === 'browser' && !!deviceId && stateRef.current?.device.id === deviceId;
  const target = () => (mode === 'browser' ? deviceId : undefined);

  /** Desbloquea el audio en móviles: debe llamarse de forma síncrona dentro de un clic. */
  const unlock = () => {
    if (mode === 'browser') void playerRef.current?.activateElement();
  };

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    window.setTimeout(refresh, 400);
  };

  const controls = {
    unlock,
    togglePlay: () => {
      unlock();
      const playing = stateRef.current?.is_playing;
      return run(() =>
        isLocal() ? playerRef.current!.togglePlay() : playing ? api.pause() : api.play(target()),
      );
    },
    play: () => {
      unlock();
      return run(() => (isLocal() ? playerRef.current!.resume() : api.play(target())));
    },
    pause: () => run(() => (isLocal() ? playerRef.current!.pause() : api.pause())),
    next: () => run(() => (isLocal() ? playerRef.current!.nextTrack() : api.next())),
    previous: () => run(() => (isLocal() ? playerRef.current!.previousTrack() : api.previous())),
    seek: (ms: number) => {
      setState((s) => (s ? { ...s, progress_ms: ms, timestamp: Date.now() } : s));
      return run(() => (isLocal() ? playerRef.current!.seek(ms) : api.seek(ms)));
    },
    setVolume: (pct: number) => {
      setState((s) => (s ? { ...s, device: { ...s.device, volume_percent: pct } } : s));
      return run(() => (isLocal() ? playerRef.current!.setVolume(pct / 100) : api.volume(pct)));
    },
    playTracks: (uris: string[], contextUri?: string, offsetUri?: string) => {
      unlock();
      setStalled(false);
      return run(() =>
        api.play(target(), contextUri ? { context_uri: contextUri, offset: offsetUri ? { uri: offsetUri } : undefined } : { uris }),
      );
    },
    transferTo: (id: string) => run(() => api.transfer(id, true)),
  };

  return { state, controls, deviceId, sdkStatus, sdkError, stalled, dismissStall: () => setStalled(false), error, refresh };
}

export type Playback = ReturnType<typeof usePlayback>;
