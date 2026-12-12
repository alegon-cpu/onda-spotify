// ¿Se está viendo Onda? En el navegador lo dice document.hidden; en la app de PC, además,
// la ventana avisa al minimizarse (allí la página sigue "visible" para que la música no se corte).
import { desktop } from './device';

let desktopHidden = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

desktop?.onHidden?.((h) => {
  desktopHidden = h;
  notify();
});
document.addEventListener('visibilitychange', notify);

export const appHidden = () => document.hidden || desktopHidden;
export function onVisibility(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
