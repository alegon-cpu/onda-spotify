// Carga perezosa del Web Playback SDK de Spotify (https://sdk.scdn.co/spotify-player.js).
export interface SdkTrack {
  id: string | null;
  uri: string;
  name: string;
  duration_ms: number;
  artists: { name: string; uri: string }[];
  album: { name: string; uri: string; images: { url: string }[] };
}
export interface SdkState {
  paused: boolean;
  position: number;
  duration: number;
  timestamp: number;
  shuffle: boolean;
  repeat_mode: 0 | 1 | 2;
  track_window: { current_track: SdkTrack | null };
}
type Listener = (arg: never) => void;
export interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, cb: Listener): boolean;
  getCurrentState(): Promise<SdkState | null>;
  togglePlay(): Promise<void>;
  resume(): Promise<void>;
  pause(): Promise<void>;
  nextTrack(): Promise<void>;
  previousTrack(): Promise<void>;
  seek(ms: number): Promise<void>;
  setVolume(v: number): Promise<void>;
  activateElement(): Promise<void>;
}
interface SpotifyNS {
  Player: new (opts: {
    name: string;
    getOAuthToken: (cb: (t: string) => void) => void;
    volume?: number;
  }) => SdkPlayer;
}
declare global {
  interface Window {
    Spotify?: SpotifyNS;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let loading: Promise<SpotifyNS> | null = null;

export function loadSdk(): Promise<SpotifyNS> {
  if (window.Spotify) return Promise.resolve(window.Spotify);
  loading ??= new Promise<SpotifyNS>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve(window.Spotify!);
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error('No se pudo descargar el reproductor de Spotify'));
    };
    document.head.appendChild(s);
  });
  return loading;
}
