// ¿Se está viendo Onda? En el navegador lo dice document.hidden; en la app de PC, además,
// la ventana avisa al minimizarse (allí la página sigue "visible" para que la música no se corte).
import { desktop } from './device';
import { onNativeBackground } from './nativeMedia';

let desktopHidden = false;
const listeners = new Set<() => void>();
/**
 * Con la app en segundo plano (o la pantalla apagada) se pone la clase "bg" en <html>: el CSS
 * congela todas las animaciones y encoge el vídeo. En la app de Android la página sigue
 * "visible" para que la música no se corte, así que document.hidden no basta.
 */
const mark = () => document.documentElement.classList.toggle('bg', document.hidden || desktopHidden);
const notify = () => {
  mark();
  listeners.forEach((l) => l());
};

desktop?.onHidden?.((h) => {
  desktopHidden = h;
  notify();
});
document.addEventListener('visibilitychange', notify);

// App de Android: la página sigue "visible" para que la música no se corte; la app avisa aquí.
onNativeBackground((h) => {
  desktopHidden = h;
  notify();
});

export const appHidden = () => document.hidden || desktopHidden;
export function onVisibility(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
