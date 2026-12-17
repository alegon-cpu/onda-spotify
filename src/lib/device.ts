const ua = navigator.userAgent;

/** iPhone, iPod o iPad (incluido iPadOS, que se presenta como Mac con pantalla táctil). */
export const isIOS =
  /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isAndroid = /Android/i.test(ua);

/** Dentro de la app descargada (.exe de PC o .apk de Android), que añade "OndaApp" al user agent. */
export const isNativeApp = /OndaApp\//.test(ua);

export const isMobile =
  isIOS || isAndroid || /Mobi/i.test(ua) || window.matchMedia('(pointer: coarse)').matches;

/** True si la app se está ejecutando instalada (pantalla de inicio / ventana propia). */
export function isStandalone(): boolean {
  return (
    isNativeApp ||
    window.matchMedia('(display-mode: standalone)').matches ||
    // Safari iOS
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/** App de PC (.exe): ventana propia con la barra de título dibujada por la app. */
export const isDesktopApp = isNativeApp && /Electron\/|OndaRust\//.test(ua);
/** 3.0.0+: la app de PC hecha en Rust (Tauri), que usa el navegador de Windows (WebView2). */
export const isRustApp = isNativeApp && /OndaRust\//.test(ua);

/** Puente con la app de PC (lo expone su preload). */
export interface OndaDesktop {
  onHidden?: (cb: (hidden: boolean) => void) => void;
  /** 2.1.1+: la ventana gana o pierde el foco */
  onFocus?: (cb: (focused: boolean) => void) => void;
  /** 2.1.0+: baja el instalador nuevo, lo ejecuta y Onda se reabre actualizada */
  installUpdate?: (url: string, onProgress: (pct: number) => void) => Promise<void>;
  discord: boolean;
  /** 2.2.0+: bandeja del sistema, atajos y mini reproductor */
  setNowPlaying?: (a: { playing: boolean; title: string; artist: string } | null) => void;
  onMedia?: (cb: (cmd: string) => void) => void;
  setMini?: (on: boolean) => void;
  onMini?: (cb: (on: boolean) => void) => void;
  setCloseToTray?: (on: boolean) => void;
  /** 3.0.0+ (app en Rust): botones de la ventana, que dibuja Onda */
  win?: {
    minimize: () => void;
    toggleMaximize: () => void;
    close: () => void;
    onMaximized?: (cb: (maximized: boolean) => void) => void;
  };
  setActivity(a: { playing: boolean; title: string; artist: string; album?: string; cover?: string; positionMs: number; durationMs: number; url?: string } | null): void;
}
export const desktop: OndaDesktop | undefined = (window as unknown as { ondaDesktop?: OndaDesktop }).ondaDesktop;

/** Versión de la app descargada (de su user agent), p. ej. "1.8.0"; '' en el navegador. */
export const appVersion = /OndaApp\/([\d.]+)/.exec(ua)?.[1] ?? '';
/** ¿La app descargada es esta versión o más nueva? (lo que la web necesita de la parte nativa) */
export function appAtLeast(v: string) {
  const a = appVersion.split('.').map(Number);
  const b = v.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return !!appVersion;
}
