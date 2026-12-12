export interface Track {
  /** id del vídeo de YouTube ('' si todavía no se ha buscado) */
  id: string;
  title: string;
  artist: string;
  /** miniatura (YouTube) */
  thumb: string;
  durationMs: number;
  /** id de Deezer (catálogo) */
  dz?: number;
  /** portada cuadrada en alta calidad (Deezer) */
  cover?: string;
  artistId?: number;
  album?: string;
  albumId?: number;
  bpm?: number;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
}

/** Una escucha (cuenta a partir de 30 s). */
export interface Play {
  id: string; // videoId
  title: string;
  artist: string;
  thumb: string;
  ts: number;
  ms: number;
  artistId?: number;
  cover?: string;
}

export type Accent = 'violeta' | 'oceano' | 'atardecer' | 'bosque' | 'rosa' | 'oro';
export type Visualizer = 'barras' | 'onda' | 'off';

export interface Settings {
  lockScreenControls: boolean;
  apiKey: string;
  autoplay: boolean;
  accent: Accent;
  dynamicColor: boolean;
  visualizer: Visualizer;
  reduceMotion: boolean;
  compact: boolean;
  greetingName: string;
  showExplicitHint: boolean;
}

/** Clave estable para comparar canciones aunque aún no tengan vídeo. */
export const trackKey = (t: Pick<Track, 'id' | 'dz' | 'title' | 'artist'>) =>
  t.dz ? `dz:${t.dz}` : t.id ? `yt:${t.id}` : `q:${t.artist}|${t.title}`.toLowerCase();

export const art = (t: Pick<Track, 'cover' | 'thumb'>) => t.cover || t.thumb;
