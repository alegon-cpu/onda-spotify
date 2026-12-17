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
  /** cuándo se metió en la lista o en favoritos (ms) */
  addedAt?: number;
  /** en listas enlazadas: qué canción de la lista original es (para no volver a buscarla) */
  src?: string;
}

export type LinkSource = 'spotify' | 'deezer' | 'youtube' | 'apple';

/** Lista enlazada: se mantiene al día con una lista de otra app. */
export interface PlaylistLink {
  url: string;
  source: LinkSource;
  /** última vez que se comprobó la original (ms) */
  syncedAt: number;
  /** canciones de la original que quitaste aquí (no vuelven al actualizar) */
  hidden?: string[];
  /** qué cambió la última vez */
  last?: { added: number; removed: number; at: number };
  /** la original tiene más canciones de las que se pueden leer (Spotify: solo enseña 100) */
  partial?: boolean;
}

/** Lista en la nube de Onda (lists/{id}): una tuya pública, o una de otra persona que has guardado. */
export interface PubInfo {
  /** id del documento lists/{id} */
  id: string;
  /** uid del dueño */
  owner: string;
  ownerName?: string;
  /** lista compartida: los «editors» también pueden añadir y quitar canciones */
  collab?: boolean;
  editors?: string[];
  /** claves de las canciones la última vez que coincidió con la nube (para juntar cambios de varios) */
  base?: string[];
  /** firma de lo último que se subió o se trajo */
  sig?: string;
  /** última vez que se miró la nube (ms) */
  at?: number;
  /** la original se borró o dejó de ser pública */
  gone?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
  link?: PlaylistLink;
  /** carpeta en Tu biblioteca ('' o sin poner: fuera de carpetas) */
  folder?: string;
  /** portada propia (foto pequeña en data:image/jpeg) */
  cover?: string;
  pub?: PubInfo;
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

export type Accent = 'violeta' | 'oceano' | 'atardecer' | 'bosque' | 'rosa' | 'oro' | 'propio';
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
  /** App de PC: mostrar en Discord lo que suena */
  discord: boolean;
  /** Ver el vídeo de YouTube (si no, se ve la portada) */
  showVideo: boolean;
  /** (antiguo) vídeo en la pantalla grande: pasa a videoMode 'grande' */
  videoFull?: boolean;
  /** vídeo de fondo detrás de la portada: nunca, en la pantalla grande o siempre */
  videoMode?: 'nunca' | 'grande' | 'siempre';
  /** difuminado del vídeo de fondo, en px */
  videoBlur?: number;
  /** Qué enseña el panel de la derecha */
  panelView: 'queue' | 'lyrics';
  /** Ahorro de datos: automático (con datos móviles), siempre o nunca */
  dataSaver: 'auto' | 'on' | 'off';
  /** App de PC: igualar el volumen entre canciones */
  normalize: boolean;
  /** ecualizador de las apps, en dB (-12…12) */
  eqBass?: number;
  eqTreble?: number;
  /** app de PC: al cerrar la ventana, Onda sigue en la bandeja del sistema */
  closeToTray?: boolean;
  /** avisos del sistema (alguien te sigue…) */
  notifications?: boolean;
  /** enseñar tus favoritos en tu perfil (los ve quien tenga cuenta) */
  publicFavs?: boolean;
  /** canciones largas (podcasts, sesiones): seguir por donde ibas */
  resumeLong?: boolean;
  /** idioma de Onda ('auto': según el aparato) */
  lang?: 'auto' | 'es' | 'en';
  /** PC: fotogramas por segundo de las animaciones de Onda (0: los de la pantalla) */
  fps?: 0 | 30 | 60 | 120;
  /** móvil: volver a sonar al conectar los cascos si se paró al quitarlos */
  resumeOnPlug?: boolean;
  /** Tema: oscuro, claro o el del sistema */
  theme: 'dark' | 'light' | 'system';
  /** Color propio (cuando accent es 'propio'), en #rrggbb */
  customAccent: string;
}

/** Clave estable para comparar canciones aunque aún no tengan vídeo. */
export const trackKey = (t: Pick<Track, 'id' | 'dz' | 'title' | 'artist'>) =>
  t.dz ? `dz:${t.dz}` : t.id ? `yt:${t.id}` : `q:${t.artist}|${t.title}`.toLowerCase();

/** Portada para canciones sin imagen (p. ej. importadas que aún no se han buscado). */
export const NO_ART =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b3170"/><stop offset="1" stop-color="#7a4a6e"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><path d="M58 28v32.5a9 9 0 1 1-5-8V34l-16 4v27.5a9 9 0 1 1-5-8V33z" fill="#efeaf6" opacity=".75"/></svg>',
  );

export const art = (t: Pick<Track, 'cover' | 'thumb'>) => t.cover || t.thumb || NO_ART;
