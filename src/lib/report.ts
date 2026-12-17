// Avisos de fallos: si Onda falla en el aparato de alguien, se guarda una nota en Firebase
// (Firestore → colección «errors») para poder arreglarlo. Sin datos personales: solo el mensaje,
// dónde falló, la versión y si es web, PC o móvil. Sin cargar Firebase (va por su API web).
import { appVersion, isAndroid, isDesktopApp, isNativeApp } from './device';

const env = import.meta.env;
const PID = env.VITE_FIREBASE_PROJECT_ID as string | undefined;
const KEY = env.VITE_FIREBASE_API_KEY as string | undefined;
const SENT = 'onda.errorsSent';
const MAX_PER_SESSION = 3;
let sent = 0;

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

/** Quita lo que podría identificar a alguien (correos, enlaces con datos, números largos). */
const clean = (s: string, max: number) =>
  s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>')
    .replace(/https?:\/\/[^\s)]+/g, (u) => u.replace(/[?#].*$/, ''))
    .replace(/\b\d{6,}\b/g, '<n>')
    .slice(0, max);

export function reportError(err: unknown, where: string) {
  if (!PID || !KEY || import.meta.env.DEV || sent >= MAX_PER_SESSION) return;
  const e = err instanceof Error ? err : new Error(String((err as { message?: string })?.message ?? err));
  const msg = clean(e.message || 'Error', 300);
  // fallos que no son de Onda (extensiones, red caída, el reproductor de YouTube…)
  if (/ResizeObserver|Script error|Failed to fetch|NetworkError|Load failed|chrome-extension|AbortError|The operation was aborted/i.test(msg)) return;
  const id = `${__APP_VERSION__.replace(/\./g, '-')}_${hash(msg + where)}`;
  let done: Record<string, number> = {};
  try {
    done = JSON.parse(localStorage.getItem(SENT) || '{}');
  } catch {}
  if (done[id] && Date.now() - done[id] < 7 * 86_400_000) return;
  done[id] = Date.now();
  const keys = Object.keys(done);
  if (keys.length > 40) for (const k of keys.slice(0, keys.length - 40)) delete done[k];
  localStorage.setItem(SENT, JSON.stringify(done));
  sent++;
  const app = isDesktopApp ? 'pc' : isNativeApp ? 'android' : isAndroid ? 'web-android' : 'web';
  const fields = {
    msg: { stringValue: msg },
    stack: { stringValue: clean(e.stack ?? '', 2000) },
    where: { stringValue: where.slice(0, 60) },
    v: { stringValue: __APP_VERSION__ },
    app: { stringValue: app + (appVersion ? ` ${appVersion}` : '') },
    at: { timestampValue: new Date().toISOString() },
  };
  // create-only: si ese mismo fallo ya está apuntado, Firebase lo rechaza (y no pasa nada)
  void fetch(`https://firestore.googleapis.com/v1/projects/${PID}/databases/(default)/documents/errors?documentId=${encodeURIComponent(id)}&key=${KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
    keepalive: true,
  }).catch(() => {});
}

/** Fallos que nadie recoge (promesas, errores sueltos). */
export function watchErrors() {
  window.addEventListener('error', (e) => {
    if (e.error) reportError(e.error, 'window');
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { code?: string } | undefined;
    // los de Firebase sin permiso o sin red ya se enseñan en pantalla
    if (r?.code) return;
    reportError(e.reason, 'promise');
  });
}
