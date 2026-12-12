import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { usePlayerCtx } from '../hooks/usePlayerContext';

const RESUME_KEY = 'onda.resumeAfterUpdate';
const WAIT_S = 3;

/**
 * Actualización automática: cuando se publica una versión nueva sale un aviso por delante de
 * todo y, a los pocos segundos, la app se reinicia sola. Si sonaba música, al volver sigue la
 * misma canción desde el mismo segundo (usePlayer guarda la cola y la posición).
 */
export function UpdatePrompt() {
  const { state, controls } = usePlayerCtx();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Busca versión nueva cada 5 min y al volver a la app.
      if (!reg) return;
      setInterval(() => void reg.update(), 5 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) void reg.update();
      });
    },
  });

  // Después de actualizar: seguir con la música si sonaba
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !state.ready) return;
    resumed.current = true;
    if (localStorage.getItem(RESUME_KEY) === '1') {
      localStorage.removeItem(RESUME_KEY);
      if (state.current) controls.play();
    }
  }, [state.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const [left, setLeft] = useState(WAIT_S);
  const playingRef = useRef(false);
  playingRef.current = state.isPlaying || state.loading;

  const restart = () => {
    localStorage.setItem(RESUME_KEY, playingRef.current ? '1' : '0');
    // guarda la canción y el segundo exactos antes de reiniciar
    window.dispatchEvent(new Event('pagehide'));
    void updateServiceWorker(true);
  };
  const restartRef = useRef(restart);
  restartRef.current = restart;

  useEffect(() => {
    if (!needRefresh) return;
    let n = WAIT_S;
    setLeft(n);
    const iv = window.setInterval(() => {
      n -= 1;
      setLeft(Math.max(0, n));
      if (n <= 0) {
        window.clearInterval(iv);
        restartRef.current();
      }
    }, 1000);
    return () => window.clearInterval(iv);
  }, [needRefresh]);

  if (!needRefresh) return null;
  const t = state.current;
  const playing = t && (state.isPlaying || state.loading);
  return (
    <div className="update-overlay" role="alertdialog" aria-modal="true" aria-labelledby="upd-title" aria-describedby="upd-desc">
      <div className="update-card">
        <div className="update-ring" style={{ ['--p' as string]: `${((WAIT_S - left) / WAIT_S) * 100}%` }}>
          <span>{left}</span>
        </div>
        <h2 id="upd-title">Nueva versión de Onda</h2>
        <p id="upd-desc">
          {playing ? `Se reinicia en ${left} s y «${t.title}» sigue sonando donde iba.` : `Se reinicia en ${left} s para ponerse al día.`}
        </p>
        <button className="btn btn-primary" onClick={restart} autoFocus>
          Actualizar ahora
        </button>
      </div>
    </div>
  );
}
