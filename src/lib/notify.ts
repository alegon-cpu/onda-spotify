// Avisos del sistema (p. ej. «X te sigue»), solo con Onda en segundo plano: si la estás mirando,
// ya lo ves en la app. En la app de Android van por el plugin nativo; en el PC y en el navegador,
// con la API de notificaciones (pide permiso una vez, desde Ajustes).
import { appAtLeast, isAndroid, isNativeApp } from './device';
import { settingsStore } from './store';
import { tr } from './i18n';

type Cap = { nativePromise?: (p: string, m: string, o: unknown) => Promise<unknown> };
const cap = () => (window as unknown as { Capacitor?: Cap }).Capacitor;

const nativeOk = () => isNativeApp && isAndroid && appAtLeast('2.2.0') && !!cap()?.nativePromise;

/** ¿Se pueden mandar avisos aquí? */
export const canNotify = () => nativeOk() || 'Notification' in window;

/** Pide permiso (desde un clic). Devuelve si quedan activados. */
export async function askNotifyPermission(): Promise<boolean> {
  if (nativeOk()) return true; // Android ya pidió permiso de notificaciones para la música
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  return (await Notification.requestPermission()) === 'granted';
}

export async function notify(title: string, body: string) {
  if (settingsStore.get().notifications === false) return;
  ({ title, body } = { title: tr(title), body: tr(body) });
  try {
    if (nativeOk()) return void (await cap()!.nativePromise!('OndaMedia', 'notify', { title, body }));
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    // en Android (navegador) solo vale a través del service worker
    const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => undefined);
    if (reg) return void (await reg.showNotification(title, { body, icon: '/pwa-192x192.png', badge: '/favicon-64.png' }));
    new Notification(title, { body, icon: '/pwa-192x192.png' });
  } catch {
    /* sin avisos */
  }
}
