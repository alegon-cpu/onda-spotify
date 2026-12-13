import { useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { isAndroid, isNativeApp } from '../lib/device';

const RESUME_KEY = 'onda.resumeAfterUpdate';
const WAIT_S = 3;

/**
 * Actualización automática: cuando se publica una versión nueva sale un aviso por delante de
 * todo y, a los pocos segundos, la app se reinicia sola. Si sonaba música, al volver sigue la
 * misma canción desde el mismo segundo (usePlayer guarda la cola y la posición).
 */
function SwUpdatePrompt() {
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

  return <UpdateOverlay needRefresh={needRefresh} apply={() => void updateServiceWorker(true)} />;
}

/** Ruta del archivo principal de la versión que se está usando. */
const currentBundle = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src') ?? '';

/**
 * App de Android: sin caché sin conexión (siempre carga lo último). Mira cada 5 min y al volver a
 * la app si se ha publicado una versión nueva y, si la hay, se reinicia como en la web.
 */
function NativeUpdatePrompt() {
  const [needRefresh, setNeed] = useState(false);
  useEffect(() => {
    const mine = currentBundle();
    if (!mine) return;
    const check = async () => {
      try {
        const html = await fetch('/', { cache: 'no-store' }).then((r) => r.text());
        const live = html.match(/\/assets\/index-[^"']+\.js/)?.[0];
        if (live && !mine.endsWith(live)) setNeed(true);
      } catch {
        /* sin conexión */
      }
    };
    const iv = window.setInterval(check, 5 * 60 * 1000);
    const onVis = () => !document.hidden && void check();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(iv);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return <UpdateOverlay needRefresh={needRefresh} apply={() => location.reload()} />;
}

export const UpdatePrompt = isNativeApp && isAndroid ? NativeUpdatePrompt : SwUpdatePrompt;

function UpdateOverlay({ needRefresh, apply }: { needRefresh: boolean; apply: () => void }) {
  const { state, controls } = usePlayerCtx();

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
    apply();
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
