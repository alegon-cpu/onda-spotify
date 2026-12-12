import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { usePlayerCtx } from '../hooks/usePlayerContext';

/**
 * Actualización automática: cuando se publica una versión nueva, la app se recarga sola.
 * Si está sonando música espera a que se pause o se pare, para no cortar la canción.
 */
export function UpdatePrompt() {
  const { state } = usePlayerCtx();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Busca versión nueva cada 10 min y al volver a la app.
      if (!reg) return;
      setInterval(() => void reg.update(), 10 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) void reg.update();
      });
    },
  });

  const busy = state.isPlaying || state.loading;
  useEffect(() => {
    if (needRefresh && !busy) void updateServiceWorker(true);
  }, [needRefresh, busy, updateServiceWorker]);

  if (!needRefresh || !busy) return null;
  return (
    <div className="toast" role="status">
      <span>Hay una versión nueva: se instalará al pausar la música</span>
      <button className="btn btn-primary btn-sm" onClick={() => void updateServiceWorker(true)}>
        Actualizar ya
      </button>
    </div>
  );
}
