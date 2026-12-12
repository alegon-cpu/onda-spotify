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
export const isDesktopApp = isNativeApp && /Electron\//.test(ua);
