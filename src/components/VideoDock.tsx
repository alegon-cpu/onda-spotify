import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { settingsStore, useStore } from '../lib/store';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { Art } from './Art';
import { appHidden } from '../lib/visibility';
import type { Settings } from '../lib/types';

/**
 * El reproductor de YouTube vive en UN solo contenedor fijo (moverlo en el DOM lo reiniciaría).
 * Cada <VideoSlot> marca un hueco en pantalla; el contenedor se coloca encima del último hueco
 * visible. Sin huecos, el reproductor se queda en un rincón de 2 px: se oye igual y no pinta nada.
 *
 * La portada va siempre delante. Según «Vídeo de la canción» el vídeo se ve detrás, difuminado:
 * - nunca: solo portada (lo que menos gasta)
 * - grande: de fondo en la pantalla grande de la canción
 * - siempre: además, detrás de la portada del panel «Reproduciendo»
 * El vídeo se recorta por los bordes para que no se vea nada de YouTube (título, logo, barras).
 */
type Listener = () => void;
type Mode = NonNullable<Settings['videoMode']>;
const slots: HTMLElement[] = [];
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());

export const videoMode = (s: Settings = settingsStore.get()): Mode => s.videoMode ?? 'nunca';
export const videoBlur = (s: Settings = settingsStore.get()) => s.videoBlur ?? 24;

// ¿Se ve ahora el vídeo? (para pedir a YouTube calidad solo cuando se nota)
let shown = false;
const shownListeners = new Set<Listener>();
const setShown = (v: boolean) => {
  if (v === shown) return;
  shown = v;
  shownListeners.forEach((l) => l());
};
/** Calidad buena solo si el vídeo se ve y casi sin difuminar; muy difuminado, la mínima basta */
export const videoVisible = () => shown && videoBlur() < 12;
export const onVideoVisible = (l: Listener) => {
  shownListeners.add(l);
  const off = settingsStore.subscribe(l);
  return () => {
    shownListeners.delete(l);
    off();
  };
};

/**
 * Hueco del vídeo. `backdrop`: fondo de la pantalla grande. `full`: la portada de la pantalla
 * grande (siempre portada: el vídeo va detrás, en el fondo).
 */
export function VideoSlot({ className = '', full = false, backdrop = false }: { className?: string; full?: boolean; backdrop?: boolean }) {
  const mode = videoMode(useStore(settingsStore));
  if (backdrop) return mode === 'nunca' ? null : <RealSlot className={`video-backdrop ${className}`} />;
  return !full && mode === 'siempre' ? <UnderSlot className={className} /> : <CoverSlot className={className} />;
}

function CoverSlot({ className }: { className: string }) {
  const { state } = usePlayerCtx();
  const t = state.current;
  if (!t) return null;
  return (
    <div className={`video-slot cover-slot ${className}`}>
      <Art t={t} big alt={`Portada de ${t.title}`} />
    </div>
  );
}

/** Hueco del panel: debajo queda la portada, por si el vídeo está en otro sitio (nada de cuadros negros) */
function UnderSlot({ className }: { className: string }) {
  const t = usePlayerCtx().state.current;
  return <RealSlot className={`cover-slot ${className}`}>{t && <Art t={t} big alt={`Portada de ${t.title}`} />}</RealSlot>;
}

function RealSlot({ className, children }: { className: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    slots.push(el);
    notify();
    const ro = new ResizeObserver(notify);
    ro.observe(el);
    return () => {
      ro.disconnect();
      slots.splice(slots.indexOf(el), 1);
      notify();
    };
  }, []);
  return (
    <div ref={ref} className={`video-slot ${className}`}>
      {children}
    </div>
  );
}

type Rect = { top: number; left: number; width: number; height: number; back: boolean; clip: string };

/** Lo que el contenedor con scroll tapa del hueco: el vídeo flota encima de todo y hay que recortarlo igual */
function clipOf(el: HTMLElement, r: DOMRect) {
  let p = el.parentElement;
  while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  if (!p) return '';
  const b = p.getBoundingClientRect();
  const c = [b.top - r.top, r.right - b.right, r.bottom - b.bottom, b.left - r.left].map((n) => Math.max(0, Math.round(n)));
  return c.some(Boolean) ? `inset(${c.map((n) => `${n}px`).join(' ')})` : '';
}

export function VideoDock({ active, hostId }: { active: boolean; hostId: string }) {
  const [rect, setRect] = useState<Rect | null>(null);
  const raf = useRef(0);
  const s = useStore(settingsStore);
  const on = videoMode(s) !== 'nunca';
  const { state } = usePlayerCtx();
  const t = state.current;

  useEffect(() => {
    if (!on) return setRect(null);
    const update = () => {
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => {
        const el = [...slots].reverse().find((x) => x.offsetParent !== null && x.clientHeight > 0);
        if (!el) return setRect((o) => (o ? null : o));
        const back = el.classList.contains('video-backdrop');
        // la pantalla grande entra deslizándose: el fondo va ya a su sitio final, sin medirlo a medias
        const r = back ? new DOMRect(0, 0, window.innerWidth, window.innerHeight) : el.getBoundingClientRect();
        const clip = back ? '' : clipOf(el, r);
        // solo si se ha movido: si no, nada que volver a dibujar
        setRect((o) =>
          o && o.top === r.top && o.left === r.left && o.width === r.width && o.height === r.height && o.back === back && o.clip === clip
            ? o
            : { top: r.top, left: r.left, width: r.width, height: r.height, back, clip },
        );
      });
    };
    listeners.add(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    // por si una animación mueve el hueco (en segundo plano, nada: no se ve)
    const iv = window.setInterval(() => !appHidden() && update(), 800);
    update();
    return () => {
      listeners.delete(update);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      window.clearInterval(iv);
    };
  }, [on]);

  const visible = on && !!rect && active;
  useEffect(() => setShown(visible), [visible]);

  const style = rect
    ? ({ top: rect.top, left: rect.left, width: rect.width, height: rect.height, clipPath: rect.clip || undefined, ['--vblur' as string]: `${videoBlur(s)}px` } as React.CSSProperties)
    : undefined;
  const where = !rect ? 'hidden-video' : rect.back ? 'backdrop' : 'slotted';
  return (
    <div className={`video-dock ${active ? '' : 'idle'} ${where}`} style={style} aria-hidden="true">
      <div className="vd-crop">
        <div id={hostId} />
      </div>
      {where === 'slotted' && t && (
        <div className="vd-cover">
          <Art t={t} big alt="" />
        </div>
      )}
    </div>
  );
}
