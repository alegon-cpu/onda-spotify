// Ahorro de datos: con datos móviles (o el ahorro de datos de Android activado) Onda pide a YouTube
// la calidad más baja (es música: el sonido no cambia) y busca por adelantado solo la siguiente canción.
import { settingsStore } from './store';

interface NetInfo extends EventTarget {
  saveData?: boolean;
  type?: string;
}
const net = (): NetInfo | undefined => (navigator as Navigator & { connection?: NetInfo }).connection;

/** ¿Estamos con datos móviles o con el ahorro de datos del sistema? (solo lo sabe Chrome/Android) */
export function onMobileData() {
  const c = net();
  return !!c && (c.saveData === true || c.type === 'cellular');
}

export function savingData() {
  const mode = settingsStore.get().dataSaver ?? 'auto';
  return mode === 'on' || (mode === 'auto' && onMobileData());
}

/** Avisa cuando cambia la conexión (Wi-Fi ↔ datos) o el ajuste. */
export function onDataSaverChange(fn: () => void) {
  const c = net();
  c?.addEventListener('change', fn);
  const off = settingsStore.subscribe(fn);
  return () => {
    c?.removeEventListener('change', fn);
    off();
  };
}
