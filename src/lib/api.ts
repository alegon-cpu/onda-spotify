import { getAccessToken, logout } from './auth';

const BASE = 'https://api.spotify.com/v1';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** fetch a la Web API de Spotify con token y un reintento tras refrescarlo. */
export async function sp<T = unknown>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = await getAccessToken();
  if (!token) {
    window.dispatchEvent(new Event('onda:logout'));
    throw new ApiError(401, 'Sesión caducada');
  }
  const res = await fetch(path.startsWith('http') ? path : BASE + path, {
    ...init,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  if (res.status === 401 && retry) {
    await getAccessToken(true);
    return sp(path, init, false);
  }
  if (res.status === 401) {
    logout();
    window.dispatchEvent(new Event('onda:logout'));
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).error?.message ?? msg;
    } catch {
      /* sin cuerpo */
    }
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// ---- Tipos mínimos ----
export interface Image { url: string; width?: number; height?: number }
export interface Artist { id: string; name: string }
export interface Track {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  artists: Artist[];
  album: { id: string; name: string; images: Image[] };
}
export interface Playlist {
  id: string;
  uri: string;
  name: string;
  images: Image[] | null;
  owner: { display_name: string };
  tracks?: { total: number };
}
export interface Device {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  volume_percent: number | null;
}
export interface PlaybackState {
  is_playing: boolean;
  progress_ms: number | null;
  timestamp: number;
  shuffle_state: boolean;
  repeat_state: 'off' | 'track' | 'context';
  device: Device;
  item: Track | null;
}
export interface Me { id: string; display_name: string; product: string; images: Image[] }

const withDevice = (deviceId?: string | null) => (deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '');

export const api = {
  me: () => sp<Me>('/me'),
  search: (q: string) =>
    sp<{ tracks: { items: Track[] } }>(`/search?type=track&limit=30&q=${encodeURIComponent(q)}`),
  myPlaylists: () => sp<{ items: Playlist[] }>('/me/playlists?limit=50'),
  playlistTracks: (id: string) =>
    sp<{ items: { track: Track | null }[] }>(`/playlists/${id}/tracks?limit=100`),
  savedTracks: () => sp<{ items: { track: Track }[] }>('/me/tracks?limit=50'),
  state: () => sp<PlaybackState | undefined>('/me/player?additional_types=track'),
  devices: () => sp<{ devices: Device[] }>('/me/player/devices'),
  transfer: (deviceId: string, play = false) =>
    sp('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play }) }),
  play: (deviceId?: string | null, body?: { uris?: string[]; context_uri?: string; offset?: { uri: string } }) =>
    sp(`/me/player/play${withDevice(deviceId)}`, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  pause: (deviceId?: string | null) => sp(`/me/player/pause${withDevice(deviceId)}`, { method: 'PUT' }),
  next: (deviceId?: string | null) => sp(`/me/player/next${withDevice(deviceId)}`, { method: 'POST' }),
  previous: (deviceId?: string | null) => sp(`/me/player/previous${withDevice(deviceId)}`, { method: 'POST' }),
  seek: (ms: number) => sp(`/me/player/seek?position_ms=${Math.round(ms)}`, { method: 'PUT' }),
  volume: (pct: number) => sp(`/me/player/volume?volume_percent=${Math.round(pct)}`, { method: 'PUT' }),
};
