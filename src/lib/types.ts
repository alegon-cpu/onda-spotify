export interface Track {
  /** id del vídeo de YouTube */
  id: string;
  title: string;
  artist: string;
  thumb: string;
  durationMs: number;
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
  ts: number; // inicio, ms epoch
  ms: number; // tiempo realmente escuchado
}

export interface Settings {
  lockScreenControls: boolean;
  apiKey: string;
}
