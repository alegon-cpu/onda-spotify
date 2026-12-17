import { useEffect, useRef, useState } from 'react';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { appAtLeast, appVersion, desktop, isAndroid, isDesktopApp, isNativeApp } from '../lib/device';
import changelog from '../changelog.json';
import { appHidden, onVisibility } from '../lib/visibility';

const RESUME_KEY = 'onda.resumeAfterUpdate';
const JUST_KEY = 'onda.justUpdated';
const WAIT_S = 8;
const LATER_MS = 10 * 60 * 1000;
/** «Más tarde» con una app que instalar: no vuelve a salir hasta dentro de unas horas */
const LATER_APP_MS = 4 * 60 * 60 * 1000;
/** Intentos de actualizar en silencio, por versión (para no recargar en bucle si algo falla) */
const TRIED_KEY = 'onda.updTried';

interface Release {
  version: string;
  notes: string[];
  /** la app instalada más nueva y dónde bajarla (desde 2.1.0; version desde 2.1.2) */
  app?: { version?: string; apk: string; exe: string };
}

/** ¿a es más nueva que b? (1.10.0 > 1.9.3) */
function newer(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

/**
 * ¿Hay que instalar también la app (.apk / .exe) y no solo recargar la web? Solo si la app publicada
 * es más nueva que la instalada: casi todas las versiones cambian solo la web y no se baja nada.
 */
function needsApp(r: Release) {
  return isNativeApp && !!appVersion && !!r.app && newer(r.app.version ?? r.version, appVersion);
}
/** ¿Hay algo que actualizar: la web o la app? */
const hasUpdate = (r: Release) => newer(r.version, __APP_VERSION__) || needsApp(r);

interface CapBridge {
  nativePromise(plugin: string, method: string, options?: object): Promise<unknown>;
  addListener(plugin: string, event: string, cb: (data: Record<string, unknown>) => void): { remove?: () => void } | unknown;
}

/**
 * Baja e instala la app nueva. PC: se instala sola y Onda se reabre. Android: se abre el instalador
 * del sistema (pide confirmar). Apps de antes de la 2.1.0 no saben hacerlo: se abre la descarga en
 * el navegador y desde ahí se instala.
 */
async function installApp(r: Release, onProgress: (pct: number) => void): Promise<'installing' | 'browser'> {
  const cap = (window as unknown as { Capacitor?: CapBridge }).Capacitor;
  if (isDesktopApp) {
    // hasta la 2.4.0 el instalador oculto moría al cerrarse Onda (bucle de actualizar): en esas se
    // baja con el navegador y se instala abriendo el archivo, una sola vez
    if (desktop?.installUpdate && appAtLeast('2.4.1')) {
      await desktop.installUpdate(r.app!.exe, onProgress);
      return 'installing';
    }
    window.open(r.app!.exe, '_blank');
    return 'browser';
  }
  if (isAndroid && cap?.nativePromise && appAtLeast('2.1.0')) {
    const sub = cap.addListener('OndaMedia', 'updateProgress', (d) => onProgress(Number(d.pct)));
    try {
      await cap.nativePromise('OndaMedia', 'installUpdate', { url: r.app!.apk });
    } finally {
      (sub as { remove?: () => void })?.remove?.();
    }
    return 'installing';
  }
  location.assign(r.app!.apk);
  return 'browser';
}

/** En la app de Android no hay caché sin conexión: siempre se carga lo último de la web. */
const useSW = 'serviceWorker' in navigator && !(isNativeApp && isAndroid);

/**
 * Mira /version.json (la versión publicada) al abrir, cada 5 min y al volver a la app. Igual en
 * PC, móvil y web, así que no depende de que el service worker se entere a tiempo.
 */
/** Lo publicado ahora mismo, sin pasar por ninguna caché. null = sin conexión. */
async function fetchRelease(): Promise<Release | null> {
  try {
    const r = (await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' }).then((x) => x.json())) as Release;
    return r?.version ? r : null;
  } catch {
    return null;
  }
}

const FOUND = 'onda:update-found';
/**
 * «Buscar actualizaciones» de Ajustes: mira la versión publicada y, si es más nueva, saca el aviso
 * al momento (aunque antes se hubiera pulsado «En 10 minutos»).
 */
export async function checkForUpdate(): Promise<'new' | 'latest' | 'offline'> {
  const r = await fetchRelease();
  if (!r) return 'offline';
  if (!hasUpdate(r)) return 'latest';
  window.dispatchEvent(new CustomEvent<Release>(FOUND, { detail: r }));
  return 'new';
}

function useNewRelease(onFound: () => void) {
  const [rel, setRel] = useState<Release | null>(null);
  /** encontrada al pulsar «Buscar actualizaciones»: se enseña el aviso aunque sea solo web */
  const [asked, setAsked] = useState(false);
  const foundRef = useRef(onFound);
  foundRef.current = onFound;
  useEffect(() => {
    const check = async () => {
      const r = await fetchRelease();
      if (r && hasUpdate(r)) setRel(r);
    };
    const onManual = (e: Event) => {
      setRel((e as CustomEvent<Release>).detail);
      setAsked(true);
      foundRef.current();
    };
    window.addEventListener(FOUND, onManual);
    const first = window.setTimeout(check, 15_000);
    // en segundo plano no se mira (con la pantalla apagada no hace falta); al volver, sí
    const iv = window.setInterval(() => !appHidden() && void check(), 5 * 60 * 1000);
    const onVis = () => !appHidden() && void check();
    const offVis = onVisibility(onVis);
    window.addEventListener('focus', onVis);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(iv);
      offVis();
      window.removeEventListener('focus', onVis);
      window.removeEventListener(FOUND, onManual);
    };
  }, []);
  return { rel, asked };
}

/** Baja la versión nueva (si hay service worker, que la active) y recarga. */
async function applyUpdate() {
  if (useSW) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => {});
        const waiting = await new Promise<ServiceWorker | null>((res) => {
          if (reg.waiting) return res(reg.waiting);
          const nw = reg.installing;
          if (!nw) return res(null);
          const t = window.setTimeout(() => res(reg.waiting), 6000);
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed') {
              window.clearTimeout(t);
              res(nw);
            }
          });
        });
        if (waiting) {
          await new Promise<void>((res) => {
            const t = window.setTimeout(res, 3000);
            navigator.serviceWorker.addEventListener('controllerchange', () => {
              window.clearTimeout(t);
              res();
            });
            waiting.postMessage({ type: 'SKIP_WAITING' });
          });
        }
      }
    } catch {
      /* se recarga igualmente */
    }
    location.reload();
    return;
  }
  // Sin service worker (app de Android): se pide la página con una dirección nueva para que el
  // WebView no reutilice nada guardado de la versión anterior.
  const u = new URL(location.href);
  u.searchParams.set('upd', String(Date.now()));
  location.replace(u.toString());
}

/** Quita el ?upd= que deja la actualización, para que no se quede en la dirección. */
if (new URL(location.href).searchParams.has('upd')) {
  const u = new URL(location.href);
  u.searchParams.delete('upd');
  history.replaceState(history.state, '', u.toString());
}

/** Registra el service worker (caché sin conexión de la web y de la app de PC). */
function useRegister() {
  useEffect(() => {
    if (!useSW || import.meta.env.DEV) return;
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }, []);
}

/**
 * Actualización: cuando se publica una versión nueva sale, por delante de todo, qué trae y una
 * cuenta atrás. Se puede actualizar ya o dejarlo para dentro de 10 minutos. Al volver, la música
 * sigue en la misma canción y el mismo segundo, y sale un aviso pequeño con la versión nueva.
 */
export function UpdatePrompt() {
  useRegister();
  const { state, controls } = usePlayerCtx();
  const [later, setLater] = useState(0);
  const { rel, asked } = useNewRelease(() => setLater(0));
  const [busy, setBusy] = useState(false);
  /** instalando la app: progreso de la descarga y en qué punto va */
  const [pct, setPct] = useState(-1);
  const [phase, setPhase] = useState<'' | 'installing' | 'browser' | 'error'>('');
  const [err, setErr] = useState('');
  const [left, setLeft] = useState(WAIT_S);
  const [, tick] = useState(0);
  // Las versiones que solo cambian la web no molestan: se aplican solas cuando Onda está escondida
  // y sin sonar (o al pulsar «Buscar actualizaciones»). Solo sale el aviso si hay app que instalar.
  const quiet = !!rel && !needsApp(rel) && !asked;
  // siempre se avisa (también de las pequeñas); si Onda está escondida y sin sonar, se pone sola
  const show = !!rel && Date.now() >= later;

  // Al pasar los 10 minutos de "más tarde", vuelve a salir
  useEffect(() => {
    if (!later) return;
    const t = window.setTimeout(() => tick((n) => n + 1), Math.max(0, later - Date.now()) + 50);
    return () => window.clearTimeout(t);
  }, [later]);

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

  const playingRef = useRef(false);
  playingRef.current = state.isPlaying || state.loading;
  const restart = () => {
    if (busy || !rel) return;
    setBusy(true);
    localStorage.setItem(RESUME_KEY, playingRef.current ? '1' : '0');
    localStorage.setItem(JUST_KEY, rel.version);
    window.dispatchEvent(new Event('pagehide')); // guarda la canción y el segundo exactos
    if (!needsApp(rel)) return void applyUpdate();
    setPhase('');
    setPct(0);
    installApp(rel, setPct).then(
      (p) => setPhase(p),
      (e: unknown) => {
        setErr(e instanceof Error ? e.message : String(e));
        setPhase('error');
        setBusy(false);
      },
    );
  };
  const restartRef = useRef(restart);
  restartRef.current = restart;

  // Actualización silenciosa: con Onda escondida y sin música, se recarga a la versión nueva.
  // Como mucho un intento por versión cada 6 h: si la recarga no llega a la nueva, no hay bucle.
  const idle = !state.isPlaying && !state.loading;
  const [hidden, setHidden] = useState(appHidden());
  useEffect(() => onVisibility(() => setHidden(appHidden())), []);
  useEffect(() => {
    if (!quiet || !rel || !idle || !hidden || busy) return;
    const [v, at] = (localStorage.getItem(TRIED_KEY) ?? '').split('|');
    if (v === rel.version && Date.now() - Number(at) < 6 * 3600_000) return;
    const id = window.setTimeout(() => {
      if (!appHidden()) return;
      localStorage.setItem(TRIED_KEY, `${rel.version}|${Date.now()}`);
      restartRef.current();
    }, 4000);
    return () => window.clearTimeout(id);
  }, [quiet, rel?.version, idle, hidden, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Instalar la app no empieza solo: puede ser una descarga grande y en el móvil hay que confirmarla
    if (!show || (rel && needsApp(rel))) return;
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
  }, [show]);

  if (!show) return <JustUpdated />;
  const t = state.current;
  const playing = t && (state.isPlaying || state.loading);
  const app = needsApp(rel);
  const desc = (() => {
    if (phase === 'error') return err;
    if (phase === 'browser') return 'Se está descargando la app nueva: ábrela cuando termine y pulsa Instalar.';
    if (phase === 'installing') return isDesktopApp ? 'Instalando… Onda se vuelve a abrir sola en unos segundos.' : 'Pulsa «Instalar» en la ventana de Android. Al terminar, pulsa «Abrir» o toca el aviso «Onda instalada».';
    if (busy) return app ? (pct >= 0 ? `Descargando la app nueva… ${pct} %` : 'Descargando la app nueva…') : 'Actualizando…';
    if (app) return isDesktopApp ? 'Se baja e instala la app nueva y Onda se vuelve a abrir sola.' : 'Se baja la app nueva y Android te pedirá instalarla. No se borra nada.';
    return playing ? `Se actualiza en ${left} s y «${t.title}» sigue sonando donde iba.` : `Se actualiza en ${left} s.`;
  })();
  return (
    <div className="update-overlay" role="alertdialog" aria-modal="true" aria-labelledby="upd-title" aria-describedby="upd-desc">
      <div className="update-card">
        <div className={`update-ring ${busy && !(app && pct > 0) ? 'busy' : ''}`} style={{ ['--p' as string]: `${app ? Math.max(0, pct) : ((WAIT_S - left) / WAIT_S) * 100}%` }}>
          <span>{app ? (busy && pct >= 0 ? `${pct}` : '⬇') : busy ? '' : left}</span>
        </div>
        <h2 id="upd-title">Onda {rel.version} ya está aquí</h2>
        {app && <p className="muted small">Esta versión trae cambios en la app: hay que instalarla.</p>}
        {rel.notes.length > 0 && (
          <ul className="update-notes">
            {rel.notes.slice(0, 4).map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <p id="upd-desc" className={`update-desc ${phase === 'error' ? 'error' : ''}`}>
          {desc}
        </p>
        <div className="update-actions">
          <button className="btn btn-primary" onClick={restart} disabled={busy} autoFocus>
            {phase === 'error' ? 'Reintentar' : 'Actualizar ahora'}
          </button>
          <button
            className="btn btn-outline"
            onClick={() => {
              setLater(Date.now() + (app ? LATER_APP_MS : LATER_MS));
              setBusy(false);
              setPhase('');
            }}
            disabled={busy && phase === ''}
          >
            {phase === 'installing' || phase === 'browser' ? 'Cerrar' : app ? 'Más tarde' : 'En 10 minutos'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Tras actualizar: aviso pequeño con la versión nueva y sus novedades. */
function JustUpdated() {
  const [ver, setVer] = useState(() => localStorage.getItem(JUST_KEY));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ver) return;
    localStorage.removeItem(JUST_KEY);
    if (ver !== __APP_VERSION__) {
      // La recarga no llegó a la versión nueva (la copia sin conexión seguía sirviendo la vieja):
      // se tira esa copia y se recarga una sola vez. Así el aviso no vuelve a salir en bucle.
      if (newer(ver, __APP_VERSION__) && !sessionStorage.getItem('onda.updHealed')) {
        sessionStorage.setItem('onda.updHealed', '1');
        void (async () => {
          try {
            const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
            await Promise.all(regs.map((r) => r.unregister()));
            const keys = (await caches?.keys()) ?? [];
            await Promise.all(keys.filter((k) => /workbox-precache|onda-pages/.test(k)).map((k) => caches.delete(k)));
          } catch {
            /* se recarga igualmente */
          }
          location.reload();
        })();
      }
      return setVer(null);
    }
    const t = window.setTimeout(() => setVer(null), 9000);
    return () => window.clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ver) return null;
  const notes = (changelog as Release[]).find((c) => c.version === ver)?.notes ?? [];
  return (
    <div className="update-toast" role="status">
      <div className="update-toast-row">
        <span>
          Actualizado a <b>Onda {ver}</b>
        </span>
        {notes.length > 0 && (
          <button className="btn btn-sm btn-outline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Cerrar' : 'Novedades'}
          </button>
        )}
        <button className="icon-btn" onClick={() => setVer(null)} aria-label="Cerrar aviso">
          ✕
        </button>
      </div>
      {open && (
        <ul className="update-notes">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
