// Puente con la música nativa de la app de Android (plugin OndaMedia): notificación, pantalla de
// bloqueo y música con la app en segundo plano. Fuera de la app no hace nada.

interface CapBridge {
  nativePromise(plugin: string, method: string, options?: object): Promise<unknown>;
  addListener(plugin: string, event: string, cb: (data: Record<string, unknown>) => void): unknown;
}
const cap = (window as unknown as { Capacitor?: CapBridge }).Capacitor;

/** True dentro del .apk con la música nativa (versión 1.6.0 o posterior). */
export const nativeMedia = !!cap?.nativePromise && /OndaApp\/(\d+)\.(\d+)/.test(navigator.userAgent) && (() => {
  const m = navigator.userAgent.match(/OndaApp\/(\d+)\.(\d+)/)!;
  return +m[1] > 1 || (+m[1] === 1 && +m[2] >= 6);
})();

export interface NativeInfo {
  title: string;
  artist: string;
  album: string;
  artwork: string;
  playing: boolean;
  durationMs: number;
  positionMs: number;
  /** las 3 siguientes de la cola, una por línea (widget grande) */
  next?: string;
  resumeOnPlug?: boolean;
}

export function nativeUpdate(info: NativeInfo) {
  if (nativeMedia) void cap!.nativePromise('OndaMedia', 'update', info).catch(() => {});
}
export function nativeStop() {
  if (nativeMedia) void cap!.nativePromise('OndaMedia', 'stop').catch(() => {});
}
export function onNativeAction(cb: (action: string, positionMs?: number) => void) {
  if (nativeMedia) cap!.addListener('OndaMedia', 'action', (d) => cb(String(d.action), d.positionMs as number | undefined));
}
export function onNativeBackground(cb: (hidden: boolean) => void) {
  if (nativeMedia) cap!.addListener('OndaMedia', 'background', (d) => cb(!!d.hidden));
}
