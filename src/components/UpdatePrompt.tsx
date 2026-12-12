import { useRegisterSW } from 'virtual:pwa-register/react';

/** Aviso cuando hay una versión nueva desplegada (registerType: 'prompt'). */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Comprueba si hay versión nueva cada 30 min y al volver a la app.
      if (!reg) return;
      setInterval(() => void reg.update(), 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) void reg.update();
      });
    },
  });

  if (!needRefresh) return null;
  return (
    <div className="toast" role="status">
      <span>Hay una versión nueva</span>
      <button className="btn btn-primary" onClick={() => void updateServiceWorker(true)}>
        Actualizar
      </button>
      <button className="btn btn-ghost" onClick={() => setNeedRefresh(false)} aria-label="Cerrar aviso">
        Más tarde
      </button>
    </div>
  );
}
