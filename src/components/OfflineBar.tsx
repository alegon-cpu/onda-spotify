import { useSyncExternalStore } from 'react';

const sub = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => {
    window.removeEventListener('online', l);
    window.removeEventListener('offline', l);
  };
};

/** Aviso fino arriba cuando no hay internet, en vez de que las cosas fallen sin explicar por qué. */
export function OfflineBar() {
  const online = useSyncExternalStore(sub, () => navigator.onLine);
  if (online) return null;
  return (
    <div className="offline-bar" role="status">
      Sin conexión: la música y las búsquedas vuelven en cuanto haya internet.
    </div>
  );
}
